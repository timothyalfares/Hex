import { getPlanLimits } from '@hex/core/billing'
import { buildMilestoneReviewEmail } from '@hex/core/emails'
import { ImportMilestonesSchema } from '@hex/core/milestone-import'
import type { EmailPort, RateLimitPort } from '@hex/core/ports'
import {
  CreateMilestoneSchema,
  TransitionMilestoneStatusSchema,
  UpdateMilestoneSchema,
} from '@hex/core/projects'
import { hasAdminRole } from '@hex/core/schemas'
import type { MilestoneRepository, ProjectRepository } from '@hex/db'
import { sendDirectOutboundEmailWithGuard } from '../outbound-email'
import { getAppBaseUrl, runNotificationBestEffort } from '../services'
import {
  type ApiHono,
  errorResponse,
  parseJsonBody,
  parseUuidParam,
  requireVerifiedEmailResponse,
  zodFieldErrors,
} from './helpers'

export function registerMilestoneRoutes(
  app: ApiHono,
  milestoneRepo: () => MilestoneRepository,
  projectRepo?: () => ProjectRepository,
  emailPort?: () => EmailPort,
  rateLimitPort?: () => RateLimitPort,
) {
  app.post('/v1/projects/:id/milestones', async (c) => {
    const tenant = c.get('tenant')
    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = CreateMilestoneSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid milestone details.',
        zodFieldErrors(parsed.error),
      )
    }

    const created = await milestoneRepo().create(
      tenant.organizationId,
      tenant.userId,
      parsedProjectId.id,
      parsed.data,
    )
    if (!created) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Project not found.')
    }
    return c.json({ milestone: created }, 201)
  })

  app.post('/v1/projects/:id/milestones/import', async (c) => {
    const tenant = c.get('tenant')
    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = ImportMilestonesSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid milestone import payload.',
        zodFieldErrors(parsed.error),
      )
    }

    const imported = await milestoneRepo().createMany(
      tenant.organizationId,
      tenant.userId,
      parsedProjectId.id,
      parsed.data.items,
    )
    if (!imported) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Project not found.')
    }

    c.header('Cache-Control', 'no-store')
    return c.json(imported, 201)
  })

  app.patch('/v1/projects/:id/milestones/:milestoneId', async (c) => {
    const tenant = c.get('tenant')
    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const parsedMilestoneId = parseUuidParam(c, 'milestoneId', 'milestone')
    if (!parsedMilestoneId.ok) {
      return parsedMilestoneId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = UpdateMilestoneSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid milestone update.',
        zodFieldErrors(parsed.error),
      )
    }

    const updated = await milestoneRepo().update(
      tenant.organizationId,
      tenant.userId,
      parsedProjectId.id,
      parsedMilestoneId.id,
      parsed.data,
    )
    if (!updated) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Milestone not found.')
    }
    return c.json({ milestone: updated })
  })

  app.post('/v1/projects/:id/milestones/:milestoneId/status', async (c) => {
    const tenant = c.get('tenant')
    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const parsedMilestoneId = parseUuidParam(c, 'milestoneId', 'milestone')
    if (!parsedMilestoneId.ok) {
      return parsedMilestoneId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = TransitionMilestoneStatusSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid milestone status transition.',
        zodFieldErrors(parsed.error),
      )
    }

    if (parsed.data.status === 'ready_for_review') {
      const unverified = requireVerifiedEmailResponse(c, tenant)
      if (unverified) return unverified
    }

    const updated = await milestoneRepo().transitionStatus(
      tenant.organizationId,
      tenant.userId,
      parsedProjectId.id,
      parsedMilestoneId.id,
      parsed.data.status,
    )
    if (!updated) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Milestone not found.')
    }
    const billingState = c.get('billingState')
    if (updated.status === 'ready_for_review' && projectRepo && emailPort) {
      await runNotificationBestEffort('milestone.ready_for_review', async () => {
        const repo = projectRepo()
        if (typeof repo.findDetailById !== 'function') return
        const detail = await repo.findDetailById(tenant.organizationId, parsedProjectId.id)
        if (!detail?.client.email || !detail.project.portalToken) return
        const template = buildMilestoneReviewEmail({
          workspaceName: tenant.organization.name,
          projectTitle: detail.project.title,
          milestoneTitle: updated.title,
          amountMinor: updated.amountMinor,
          currency: updated.currency,
          portalUrl: `${getAppBaseUrl()}/p/${encodeURIComponent(detail.project.portalToken)}`,
        })
        if (rateLimitPort) {
          await sendDirectOutboundEmailWithGuard({
            emailVerified: tenant.userEmailVerified,
            organizationId: tenant.organizationId,
            input: { to: detail.client.email, replyTo: tenant.userEmail, ...template },
            emailPort: emailPort(),
            rateLimitPort: rateLimitPort(),
            eventName: 'milestone.ready_for_review',
            limits: billingState ? getPlanLimits(billingState) : undefined,
          })
          return
        }
        await emailPort().sendEmail({
          to: detail.client.email,
          replyTo: tenant.userEmail,
          ...template,
        })
      })
    }
    return c.json({ milestone: updated })
  })

  app.delete('/v1/projects/:id/milestones/:milestoneId', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can delete milestones.',
      )
    }

    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const parsedMilestoneId = parseUuidParam(c, 'milestoneId', 'milestone')
    if (!parsedMilestoneId.ok) {
      return parsedMilestoneId.response
    }

    const deleted = await milestoneRepo().delete(
      tenant.organizationId,
      tenant.userId,
      parsedProjectId.id,
      parsedMilestoneId.id,
    )
    if (!deleted) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Milestone not found.')
    }
    return c.body(null, 204)
  })
}
