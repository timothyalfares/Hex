import { randomUUID } from 'node:crypto'
import { canCreateInvite, canWriteWorkspace } from '@hex/core/billing'
import {
  type InviteTeamMemberInput,
  type TeamGuardResult,
  type WorkspaceRole,
  guardMemberRemoval,
  guardRoleChange,
} from '@hex/core/roles'
import { parseRoleList } from '@hex/core/schemas'
import { and, asc, count, eq, sql } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError, getPostgresErrorCode } from '../errors'
import { auditLog, invitation, member, session, user, workspaceSettings } from '../schema'
import type { TeamInvitationRecord, TeamMemberRecord, TeamRepository } from './team-types'

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000

function throwGuard(result: TeamGuardResult): void {
  if (result.ok) return
  if (result.code === 'LAST_OWNER') throw new RepoError(409, 'LAST_OWNER', result.message)
  if (result.code === 'NO_CHANGE') throw new RepoError(400, 'VALIDATION_ERROR', result.message)
  throw new RepoError(403, 'FORBIDDEN_ROLE', result.message)
}

export class DrizzleTeamRepository implements TeamRepository {
  constructor(private readonly db: Database) {}

  async list(organizationId: string) {
    const [members, invitations] = await Promise.all([
      this.db
        .select({
          id: member.id,
          userId: member.userId,
          name: user.name,
          email: user.email,
          role: member.role,
          createdAt: member.createdAt,
        })
        .from(member)
        .innerJoin(user, eq(member.userId, user.id))
        .where(eq(member.organizationId, organizationId))
        .orderBy(asc(member.createdAt), asc(member.id)),
      this.db
        .select()
        .from(invitation)
        .where(and(eq(invitation.organizationId, organizationId), eq(invitation.status, 'pending')))
        .orderBy(asc(invitation.createdAt), asc(invitation.id)),
    ])
    return { members: members satisfies TeamMemberRecord[], invitations }
  }

  async createInvitation(
    organizationId: string,
    actorId: string,
    input: InviteTeamMemberInput,
  ): Promise<TeamInvitationRecord> {
    const email = input.email.trim().toLowerCase()
    try {
      return await this.db.transaction(async (tx) => {
        // Lock workspace_settings to serialize pending-invite quota checks inside the tx.
        const [settings] = await tx
          .select({
            plan: workspaceSettings.plan,
            subscriptionStatus: workspaceSettings.subscriptionStatus,
            trialEndsAt: workspaceSettings.trialEndsAt,
          })
          .from(workspaceSettings)
          .where(eq(workspaceSettings.organizationId, organizationId))
          .for('update')
          .limit(1)

        const billingState = settings
          ? {
              plan: settings.plan,
              subscriptionStatus: settings.subscriptionStatus,
              trialEndsAt: settings.trialEndsAt,
            }
          : { plan: 'trial' as const, subscriptionStatus: 'trialing' as const, trialEndsAt: null }
        const now = new Date()
        if (!canWriteWorkspace(billingState, now)) {
          throw new RepoError(
            402,
            'TRIAL_EXPIRED',
            'Your trial has expired or your subscription is inactive. Upgrade to Studio to invite teammates.',
          )
        }
        const [pendingCountRow] = await tx
          .select({ total: count() })
          .from(invitation)
          .where(
            and(eq(invitation.organizationId, organizationId), eq(invitation.status, 'pending')),
          )
        if (!canCreateInvite(billingState, Number(pendingCountRow?.total ?? 0), now)) {
          throw new RepoError(
            402,
            'TRIAL_LIMIT_REACHED',
            'Trial workspaces can have up to 5 pending invitations. Upgrade to Studio for unlimited invites.',
          )
        }

        const [existingMember] = await tx
          .select({ id: member.id })
          .from(member)
          .innerJoin(user, eq(member.userId, user.id))
          .where(
            and(eq(member.organizationId, organizationId), sql`lower(${user.email}) = ${email}`),
          )
          .limit(1)
        if (existingMember) {
          throw new RepoError(409, 'ALREADY_MEMBER', 'This person is already a workspace member.')
        }

        const [pending] = await tx
          .select({ id: invitation.id })
          .from(invitation)
          .where(
            and(
              eq(invitation.organizationId, organizationId),
              eq(invitation.status, 'pending'),
              sql`lower(${invitation.email}) = ${email}`,
            ),
          )
          .limit(1)
        if (pending) {
          throw new RepoError(
            409,
            'ALREADY_INVITED',
            'This email already has a pending invitation.',
          )
        }

        const [created] = await tx
          .insert(invitation)
          .values({
            id: randomUUID(),
            organizationId,
            email,
            role: input.role,
            status: 'pending',
            expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
            inviterId: actorId,
          })
          .returning()
        if (!created) throw new Error('Failed to create invitation.')

        // Non-PII audit metadata: ids and roles only, never the invitee email.
        await tx.insert(auditLog).values({
          organizationId,
          actorId,
          actorType: 'user',
          action: 'team.invited',
          entityType: 'invitation',
          entityId: created.id,
          metadata: { role: input.role },
        })
        return created
      })
    } catch (error) {
      // Concurrent duplicate invite or unique violation: surface as a clean 409.
      if (getPostgresErrorCode(error) === '23505') {
        throw new RepoError(409, 'ALREADY_INVITED', 'This email already has a pending invitation.')
      }
      throw error
    }
  }

  async cancelInvitation(organizationId: string, actorId: string, invitationId: string) {
    return this.db.transaction(async (tx) => {
      const [canceled] = await tx
        .update(invitation)
        .set({ status: 'canceled' })
        .where(
          and(
            eq(invitation.id, invitationId),
            eq(invitation.organizationId, organizationId),
            eq(invitation.status, 'pending'),
          ),
        )
        .returning()
      if (!canceled) return null

      await tx.insert(auditLog).values({
        organizationId,
        actorId,
        actorType: 'user',
        action: 'team.invite_canceled',
        entityType: 'invitation',
        entityId: canceled.id,
        metadata: { role: canceled.role },
      })
      return canceled
    })
  }

  async findPendingInvitationById(organizationId: string, invitationId: string) {
    const [found] = await this.db
      .select()
      .from(invitation)
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(invitation.organizationId, organizationId),
          eq(invitation.status, 'pending'),
        ),
      )
      .limit(1)
    return found ?? null
  }

  async resendInvitation(organizationId: string, invitationId: string) {
    const [updated] = await this.db
      .update(invitation)
      .set({ expiresAt: new Date(Date.now() + INVITATION_TTL_MS) })
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(invitation.organizationId, organizationId),
          eq(invitation.status, 'pending'),
        ),
      )
      .returning()
    return updated ?? null
  }

  /** Loads the target member (org-scoped) and locks org member rows to serialize multi-role owner checks. */
  private async lockTarget(
    tx: Parameters<Parameters<Database['transaction']>[0]>[0],
    organizationId: string,
    memberId: string,
  ) {
    const orgMembers = await tx
      .select({ id: member.id, role: member.role })
      .from(member)
      .where(eq(member.organizationId, organizationId))
      .for('update')
    const ownerCount = orgMembers.filter((m) => parseRoleList(m.role).includes('owner')).length
    const [target] = await tx
      .select({
        id: member.id,
        userId: member.userId,
        name: user.name,
        email: user.email,
        role: member.role,
        createdAt: member.createdAt,
      })
      .from(member)
      .innerJoin(user, eq(member.userId, user.id))
      .where(and(eq(member.id, memberId), eq(member.organizationId, organizationId)))
      .for('update', { of: member })
      .limit(1)
    if (!target) throw new RepoError(404, 'NOT_FOUND', 'Member not found.')
    return { target, ownerCount }
  }

  async updateMemberRole(
    organizationId: string,
    actor: { userId: string; roles: readonly string[] },
    memberId: string,
    newRole: WorkspaceRole,
  ): Promise<TeamMemberRecord> {
    return this.db.transaction(async (tx) => {
      const { target, ownerCount } = await this.lockTarget(tx, organizationId, memberId)
      throwGuard(
        guardRoleChange({
          actorRoles: actor.roles,
          targetRoles: parseRoleList(target.role),
          newRole,
          ownerCount,
        }),
      )
      await tx
        .update(member)
        .set({ role: newRole })
        .where(and(eq(member.id, target.id), eq(member.organizationId, organizationId)))
      await tx.insert(auditLog).values({
        organizationId,
        actorId: actor.userId,
        actorType: 'user',
        action: 'team.role_changed',
        entityType: 'member',
        entityId: target.id,
        metadata: { targetUserId: target.userId, oldRole: target.role, newRole },
      })
      return { ...target, role: newRole }
    })
  }

  async removeMember(
    organizationId: string,
    actor: { userId: string; roles: readonly string[] },
    memberId: string,
  ) {
    return this.db.transaction(async (tx) => {
      const { target, ownerCount } = await this.lockTarget(tx, organizationId, memberId)
      const self = target.userId === actor.userId
      throwGuard(
        guardMemberRemoval({
          actorRoles: actor.roles,
          targetRoles: parseRoleList(target.role),
          isSelf: self,
          ownerCount,
        }),
      )
      await tx
        .delete(member)
        .where(and(eq(member.id, target.id), eq(member.organizationId, organizationId)))
      // Avoid leaving the removed user on a dangling active workspace.
      await tx
        .update(session)
        .set({ activeOrganizationId: null })
        .where(
          and(eq(session.userId, target.userId), eq(session.activeOrganizationId, organizationId)),
        )
      await tx.insert(auditLog).values({
        organizationId,
        actorId: actor.userId,
        actorType: 'user',
        action: 'team.member_removed',
        entityType: 'member',
        entityId: target.id,
        metadata: { targetUserId: target.userId, role: target.role, self },
      })
      return { id: target.id, userId: target.userId, self }
    })
  }
}
