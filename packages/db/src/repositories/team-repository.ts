import { randomUUID } from 'node:crypto'
import type { InviteTeamMemberInput } from '@hex/core/roles'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError, getPostgresErrorCode } from '../errors'
import { auditLog, invitation, member, user } from '../schema'
import type { TeamInvitationRecord, TeamMemberRecord, TeamRepository } from './team-types'

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000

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
}
