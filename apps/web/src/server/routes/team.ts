import { canCreateInvite, canWriteWorkspace, getPlanLimits } from '@hex/core/billing'
import type { EmailPort, RateLimitPort } from '@hex/core/ports'
import {
  type InviteTeamMemberInput,
  InviteTeamMemberSchema,
  UpdateMemberRoleSchema,
  canManageTeam,
  guardInvite,
} from '@hex/core/roles'
import type { BillingRepository, TeamInvitationRecord, TeamRepository } from '@hex/db'
import { sendInvitationEmailHook } from '../invitation-email'
import { checkOutboundEmailQuota } from '../outbound-email'
import {
  checkRateLimitSafe,
  computeRetryAfterSeconds,
  getAppBaseUrl,
  runNotificationBestEffort,
} from '../services'
import type { TenantContext } from '../session'
import {
  type ApiHono,
  errorResponse,
  parseEmptyJsonBody,
  parseJsonBody,
  requireVerifiedEmailResponse,
  zodFieldErrors,
} from './helpers'

export const TEAM_INVITE_RATE_LIMIT = { limit: 20, windowSeconds: 3600 } as const
const MAX_ID_LENGTH = 128

function toInvitationDto(row: TeamInvitationRecord) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    status: row.status,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  }
}

async function sendInvite(
  emailPort: EmailPort,
  tenant: TenantContext,
  row: Pick<TeamInvitationRecord, 'id' | 'email' | 'role'>,
) {
  await sendInvitationEmailHook(
    {
      id: row.id,
      email: row.email,
      role: row.role,
      organization: { name: tenant.organization.name },
      inviter: { user: { name: tenant.userName, email: tenant.userEmail } },
    },
    emailPort,
    getAppBaseUrl(),
  )
}

export function registerTeamRoutes(
  app: ApiHono,
  teamRepo: () => TeamRepository,
  emailPort: () => EmailPort,
  rateLimitPort: () => RateLimitPort,
  billingRepo?: () => BillingRepository,
) {
  const forbidden = (c: Parameters<typeof errorResponse>[0], message: string) =>
    errorResponse(c, 403, 'FORBIDDEN_ROLE', message)

  async function rateLimited(c: Parameters<typeof errorResponse>[0], orgId: string) {
    const result = await checkRateLimitSafe(
      rateLimitPort(),
      `team-invite:${orgId}`,
      TEAM_INVITE_RATE_LIMIT.limit,
      TEAM_INVITE_RATE_LIMIT.windowSeconds,
    )
    if (result.allowed) return null
    c.header('Retry-After', String(computeRetryAfterSeconds(result.resetAtMs)))
    return errorResponse(c, 429, 'RATE_LIMITED', 'Too many invitations. Try again later.')
  }

  app.get('/v1/team', async (c) => {
    const tenant = c.get('tenant')
    const { members, invitations } = await teamRepo().list(tenant.organizationId)
    return c.json({
      members: members.map((m) => ({
        id: m.id,
        userId: m.userId,
        name: m.name,
        email: m.email,
        role: m.role,
        createdAt: m.createdAt,
      })),
      invitations: invitations.map(toInvitationDto),
    })
  })

  app.post('/v1/team/invitations', async (c) => {
    const tenant = c.get('tenant')
    if (!canManageTeam(tenant.roles)) {
      return forbidden(c, 'Only workspace owners or admins can invite teammates.')
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }
    const parsed = InviteTeamMemberSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid invitation.',
        zodFieldErrors(parsed.error),
      )
    }
    const input: InviteTeamMemberInput = parsed.data
    const guard = guardInvite(tenant.roles, input.role)
    if (!guard.ok) return forbidden(c, guard.message)

    const unverified = requireVerifiedEmailResponse(c, tenant)
    if (unverified) return unverified

    const limited = await rateLimited(c, tenant.organizationId)
    if (limited) return limited

    const billingState = c.get('billingState')
    if (billingRepo) {
      const bRepo = billingRepo()
      const state = billingState ?? (await bRepo.getBillingState(tenant.organizationId))
      const { pendingInviteCount } = await bRepo.getUsageCounts(tenant.organizationId)
      const now = new Date()
      if (!canCreateInvite(state, pendingInviteCount, now)) {
        if (!canWriteWorkspace(state, now)) {
          return errorResponse(
            c,
            402,
            'TRIAL_EXPIRED',
            'Your trial has expired or your subscription is inactive. Upgrade to Studio to invite teammates.',
          )
        }
        return errorResponse(
          c,
          402,
          'TRIAL_LIMIT_REACHED',
          'Trial workspaces can have up to 5 pending invitations. Upgrade to Studio for unlimited invites.',
        )
      }
    }

    const emailQuota = await checkOutboundEmailQuota(rateLimitPort(), {
      organizationId: tenant.organizationId,
      recipientEmail: input.email,
      limits: billingState ? getPlanLimits(billingState) : undefined,
    })
    if (!emailQuota.allowed) {
      c.header('Retry-After', String(computeRetryAfterSeconds(emailQuota.resetAtMs)))
      return errorResponse(c, 429, 'RATE_LIMITED', 'Outbound email limit reached. Try again later.')
    }

    const created = await teamRepo().createInvitation(tenant.organizationId, tenant.userId, input)
    await runNotificationBestEffort('team.invitation', () =>
      sendInvite(emailPort(), tenant, created),
    )
    return c.json({ invitation: toInvitationDto(created) }, 201)
  })

  app.post('/v1/team/invitations/:id/resend', async (c) => {
    const tenant = c.get('tenant')
    if (!canManageTeam(tenant.roles)) {
      return forbidden(c, 'Only workspace owners or admins can resend invitations.')
    }
    const id = c.req.param('id')
    if (!id || id.length > MAX_ID_LENGTH) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Invalid invitation ID format.')
    }
    const body = await parseEmptyJsonBody(c)
    if (!body.ok) return body.response

    const unverified = requireVerifiedEmailResponse(c, tenant)
    if (unverified) return unverified

    const limited = await rateLimited(c, tenant.organizationId)
    if (limited) return limited

    const repo = teamRepo()
    const existing =
      typeof repo.findPendingInvitationById === 'function'
        ? await repo.findPendingInvitationById(tenant.organizationId, id)
        : null
    if (!existing) return errorResponse(c, 404, 'NOT_FOUND', 'Invitation not found.')

    const billingState = c.get('billingState')
    const emailQuota = await checkOutboundEmailQuota(rateLimitPort(), {
      organizationId: tenant.organizationId,
      recipientEmail: existing.email,
      limits: billingState ? getPlanLimits(billingState) : undefined,
    })
    if (!emailQuota.allowed) {
      c.header('Retry-After', String(computeRetryAfterSeconds(emailQuota.resetAtMs)))
      return errorResponse(c, 429, 'RATE_LIMITED', 'Outbound email limit reached. Try again later.')
    }

    const updated = await repo.resendInvitation(tenant.organizationId, id)
    if (!updated) return errorResponse(c, 404, 'NOT_FOUND', 'Invitation not found.')
    await runNotificationBestEffort('team.invitation_resend', () =>
      sendInvite(emailPort(), tenant, updated),
    )
    return c.json({ invitation: toInvitationDto(updated) })
  })

  app.delete('/v1/team/invitations/:id', async (c) => {
    const tenant = c.get('tenant')
    if (!canManageTeam(tenant.roles)) {
      return forbidden(c, 'Only workspace owners or admins can cancel invitations.')
    }
    const id = c.req.param('id')
    if (!id || id.length > MAX_ID_LENGTH) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Invalid invitation ID format.')
    }
    const canceled = await teamRepo().cancelInvitation(tenant.organizationId, tenant.userId, id)
    if (!canceled) return errorResponse(c, 404, 'NOT_FOUND', 'Invitation not found.')
    return c.json({ invitation: toInvitationDto(canceled) })
  })

  app.patch('/v1/team/members/:memberId', async (c) => {
    const tenant = c.get('tenant')
    if (!canManageTeam(tenant.roles)) {
      return forbidden(c, 'Only workspace owners or admins can change roles.')
    }
    const memberId = c.req.param('memberId')
    if (!memberId || memberId.length > MAX_ID_LENGTH) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Invalid member ID format.')
    }
    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }
    const parsed = UpdateMemberRoleSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid role.',
        zodFieldErrors(parsed.error),
      )
    }
    const updated = await teamRepo().updateMemberRole(
      tenant.organizationId,
      { userId: tenant.userId, roles: tenant.roles },
      memberId,
      parsed.data.role,
    )
    return c.json({
      member: {
        id: updated.id,
        userId: updated.userId,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        createdAt: updated.createdAt,
      },
    })
  })

  // Owners/admins remove others; any member may remove themselves (leave). The repository
  // decides self vs other from the resolved target, never from client input.
  app.delete('/v1/team/members/:memberId', async (c) => {
    const tenant = c.get('tenant')
    const memberId = c.req.param('memberId')
    if (!memberId || memberId.length > MAX_ID_LENGTH) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Invalid member ID format.')
    }
    const removed = await teamRepo().removeMember(
      tenant.organizationId,
      { userId: tenant.userId, roles: tenant.roles },
      memberId,
    )
    return c.json({ removed: { id: removed.id, self: removed.self } })
  })
}
