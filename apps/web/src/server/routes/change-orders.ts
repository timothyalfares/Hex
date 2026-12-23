import {
  CreateChangeOrderSchema,
  TransitionChangeOrderStatusSchema,
  UpdateChangeOrderSchema,
} from '@hex/core/change-orders'
import { buildChangeOrderSentEmail } from '@hex/core/emails'
import type { EmailPort } from '@hex/core/ports'
import { hasAdminRole } from '@hex/core/schemas'
import type { ChangeOrderRepository, ProjectRepository } from '@hex/db'
import { getAppBaseUrl, runNotificationBestEffort } from '../services'
import {
  type ApiHono,
  errorResponse,
  parseJsonBody,
  parseUuidParam,
  zodFieldErrors,
} from './helpers'

export function registerChangeOrderRoutes(
  app: ApiHono,
  changeOrderRepo: () => ChangeOrderRepository,
  projectRepo?: () => ProjectRepository,
  emailPort?: () => EmailPort,
) {
  app.post('/v1/projects/:id/change-orders', async (c) => {
    const tenant = c.get('tenant')
    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = CreateChangeOrderSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid change order details.',
        zodFieldErrors(parsed.error),
      )
    }

    const isAdmin = hasAdminRole(tenant.roles)
    if (parsed.data.amountDeltaMinor < 0 && !isAdmin) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can create negative scope credits.',
      )
    }

    const created = await changeOrderRepo().create(
      tenant.organizationId,
      tenant.userId,
      isAdmin,
      parsedProjectId.id,
      parsed.data,
    )
    if (!created) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Project not found.')
    }
    return c.json({ changeOrder: created }, 201)
  })

  app.patch('/v1/projects/:id/change-orders/:changeOrderId', async (c) => {
    const tenant = c.get('tenant')
    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const parsedChangeOrderId = parseUuidParam(c, 'changeOrderId', 'change order')
    if (!parsedChangeOrderId.ok) {
      return parsedChangeOrderId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = UpdateChangeOrderSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid change order update.',
        zodFieldErrors(parsed.error),
      )
    }

    const isAdmin = hasAdminRole(tenant.roles)
    if (
      parsed.data.amountDeltaMinor !== undefined &&
      parsed.data.amountDeltaMinor < 0 &&
      !isAdmin
    ) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can edit negative scope credits.',
      )
    }

    const updated = await changeOrderRepo().update(
      tenant.organizationId,
      tenant.userId,
      isAdmin,
      parsedProjectId.id,
      parsedChangeOrderId.id,
      parsed.data,
    )
    if (!updated) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Change order not found.')
    }
    return c.json({ changeOrder: updated })
  })

  app.post('/v1/projects/:id/change-orders/:changeOrderId/status', async (c) => {
    const tenant = c.get('tenant')
    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const parsedChangeOrderId = parseUuidParam(c, 'changeOrderId', 'change order')
    if (!parsedChangeOrderId.ok) {
      return parsedChangeOrderId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = TransitionChangeOrderStatusSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid change order status transition.',
        zodFieldErrors(parsed.error),
      )
    }

    const updated = await changeOrderRepo().transitionStatus(
      tenant.organizationId,
      tenant.userId,
      hasAdminRole(tenant.roles),
      parsedProjectId.id,
      parsedChangeOrderId.id,
      parsed.data.status,
    )
    if (!updated) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Change order not found.')
    }
    if (updated.status === 'sent' && projectRepo && emailPort) {
      await runNotificationBestEffort('change_order.sent', async () => {
        const repo = projectRepo()
        if (typeof repo.findDetailById !== 'function') return
        const detail = await repo.findDetailById(tenant.organizationId, parsedProjectId.id)
        if (!detail?.client.email || !detail.project.portalToken) return
        const template = buildChangeOrderSentEmail({
          workspaceName: tenant.organization.name,
          projectTitle: detail.project.title,
          changeOrderTitle: updated.title,
          amountDeltaMinor: updated.amountDeltaMinor,
          daysDelta: updated.daysDelta,
          currency: updated.currency,
          portalUrl: `${getAppBaseUrl()}/p/${encodeURIComponent(detail.project.portalToken)}`,
        })
        await emailPort().sendEmail({ to: detail.client.email, ...template })
      })
    }
    return c.json({ changeOrder: updated })
  })

  app.delete('/v1/projects/:id/change-orders/:changeOrderId', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can delete change orders.',
      )
    }

    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const parsedChangeOrderId = parseUuidParam(c, 'changeOrderId', 'change order')
    if (!parsedChangeOrderId.ok) {
      return parsedChangeOrderId.response
    }

    const deleted = await changeOrderRepo().delete(
      tenant.organizationId,
      tenant.userId,
      parsedProjectId.id,
      parsedChangeOrderId.id,
    )
    if (!deleted) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Change order not found.')
    }
    return c.body(null, 204)
  })
}
