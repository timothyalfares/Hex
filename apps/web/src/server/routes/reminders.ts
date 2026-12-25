import { getPlanLimits } from '@hex/core/billing'
import {
  type EmailTemplateOutput,
  buildChangeOrderReminderEmail,
  buildInvoiceReminderEmail,
  buildMilestoneReminderEmail,
} from '@hex/core/emails'
import type { CurrencyCode } from '@hex/core/money'
import type { EmailPort, RateLimitPort } from '@hex/core/ports'
import {
  REMINDER_COOLDOWN_MS,
  REMINDER_LOCK_WINDOW_SECONDS,
  type ReminderEntityType,
  SendReminderSchema,
  buildReminderLockKey,
  canRemindChangeOrder,
  canRemindInvoice,
  canRemindMilestone,
  getReminderCooldownState,
  isInvoiceOverdueAt,
} from '@hex/core/reminders'
import { hasAdminRole } from '@hex/core/schemas'
import type { InvoiceRepository, ProjectRepository, ReminderRepository } from '@hex/db'
import type { Context } from 'hono'
import { checkOutboundEmailQuota } from '../outbound-email'
import { checkRateLimitSafe, computeRetryAfterSeconds, getAppBaseUrl } from '../services'
import type { TenantContext } from '../session'
import {
  type ApiHono,
  type AppVariables,
  JSON_CONTENT_TYPE_RE,
  errorResponse,
  parseUuidParam,
  readBoundedBodyText,
  requireVerifiedEmailResponse,
  zodFieldErrors,
} from './helpers'

const MAX_REMINDER_BODY_BYTES = 4096

async function parseOptionalReminderBody(
  c: Context,
): Promise<{ ok: true; note: string | null } | { ok: false; response: Response }> {
  const readResult = await readBoundedBodyText(c, MAX_REMINDER_BODY_BYTES)
  if (!readResult.ok) {
    if (readResult.reason === 'too_large') {
      return {
        ok: false,
        response: errorResponse(c, 413, 'VALIDATION_ERROR', 'Request body is too large.'),
      }
    }
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', 'Failed to read request body.'),
    }
  }

  const trimmed = readResult.text.trim()
  if (trimmed.length === 0) {
    return { ok: true, note: null }
  }

  const contentType = c.req.header('content-type') ?? ''
  if (!JSON_CONTENT_TYPE_RE.test(contentType)) {
    return {
      ok: false,
      response: errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        'Content-Type must be application/json when sending a request body.',
      ),
    }
  }

  let rawData: unknown
  try {
    rawData = JSON.parse(trimmed)
  } catch {
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.'),
    }
  }

  const parsed = SendReminderSchema.safeParse(rawData)
  if (!parsed.success) {
    return {
      ok: false,
      response: errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid reminder details.',
        zodFieldErrors(parsed.error),
      ),
    }
  }

  return { ok: true, note: parsed.data.note ?? null }
}

async function executeReminderSend(params: {
  c: Context<{ Variables: AppVariables }>
  tenant: TenantContext
  entityType: ReminderEntityType
  entityId: string
  recipientEmail: string
  note: string | null
  template: EmailTemplateOutput
  reminderRepo: ReminderRepository
  emailPort: EmailPort
  rateLimitPort: RateLimitPort
}): Promise<Response> {
  const { c, tenant, entityType, entityId, recipientEmail, note, template } = params
  const now = new Date()

  // 1. Authoritative durable 24h cooldown from audit_log (survives cold starts / instances).
  const lastRemindedAt = await params.reminderRepo.getLatestReminderAt(
    tenant.organizationId,
    entityType,
    entityId,
  )
  const cooldown = getReminderCooldownState(lastRemindedAt, now)
  if (!cooldown.eligible) {
    c.header('Retry-After', String(cooldown.retryAfterSeconds))
    return errorResponse(
      c,
      429,
      'RATE_LIMITED',
      'A reminder was already sent within the last 24 hours. Please try again later.',
    )
  }

  // 2. Short 60s distributed lock prevents double-click duplicate sends before audit_log commits.
  const lockCheck = await checkRateLimitSafe(
    params.rateLimitPort,
    buildReminderLockKey(tenant.organizationId, entityType, entityId),
    1,
    REMINDER_LOCK_WINDOW_SECONDS,
  )
  if (!lockCheck.allowed) {
    c.header('Retry-After', String(computeRetryAfterSeconds(lockCheck.resetAtMs, now.getTime())))
    return errorResponse(
      c,
      429,
      'RATE_LIMITED',
      'A reminder send is already in progress. Please wait a minute before retrying.',
    )
  }

  // 3. Enforce workspace outbound email quota after per-entity checks so retries don't drain quota.
  const billingState = c.get('billingState')
  const quota = await checkOutboundEmailQuota(params.rateLimitPort, {
    organizationId: tenant.organizationId,
    recipientEmail,
    limits: billingState ? getPlanLimits(billingState) : undefined,
  })
  if (!quota.allowed) {
    c.header('Retry-After', String(computeRetryAfterSeconds(quota.resetAtMs, now.getTime())))
    return errorResponse(
      c,
      429,
      'RATE_LIMITED',
      'Outbound email limit reached. Please try again later.',
    )
  }

  // 4. Await provider delivery directly so failures return 502 without burning the 24h cooldown.
  try {
    await params.emailPort.sendEmail({
      to: recipientEmail,
      replyTo: tenant.userEmail,
      ...template,
    })
  } catch {
    console.error('[hex:reminder:error]', {
      requestId: c.get('requestId'),
      entityType,
      status: 'send_failed',
    })
    return errorResponse(
      c,
      502,
      'INTERNAL_ERROR',
      'Unable to send reminder email right now. Please try again later.',
    )
  }

  // 5. Record non-PII audit entry after successful send.
  const sentAt = new Date()
  try {
    await params.reminderRepo.recordReminderSent({
      organizationId: tenant.organizationId,
      actorId: tenant.userId,
      entityType,
      entityId,
      hasNote: note !== null,
      sentAt,
    })
  } catch {
    console.error('[hex:reminder:audit_error]', {
      requestId: c.get('requestId'),
      entityType,
      status: 'audit_failed',
    })
  }

  return c.json({
    sentAt: sentAt.toISOString(),
    nextEligibleAt: new Date(sentAt.getTime() + REMINDER_COOLDOWN_MS).toISOString(),
  })
}

export function registerReminderRoutes(
  app: ApiHono,
  reminderRepo: () => ReminderRepository,
  projectRepo: () => ProjectRepository,
  invoiceRepo: () => InvoiceRepository,
  emailPort: () => EmailPort,
  rateLimitPort: () => RateLimitPort,
) {
  app.post('/v1/projects/:id/milestones/:milestoneId/remind', async (c) => {
    const tenant = c.get('tenant')
    const unverified = requireVerifiedEmailResponse(c, tenant)
    if (unverified) return unverified

    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) return parsedProjectId.response

    const parsedMilestoneId = parseUuidParam(c, 'milestoneId', 'milestone')
    if (!parsedMilestoneId.ok) return parsedMilestoneId.response

    const body = await parseOptionalReminderBody(c)
    if (!body.ok) return body.response

    const detail = await projectRepo().findDetailById(tenant.organizationId, parsedProjectId.id)
    if (!detail) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Project not found.')
    }

    const milestone = detail.milestones.find((m) => m.id === parsedMilestoneId.id)
    if (!milestone) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Milestone not found.')
    }

    if (!canRemindMilestone(detail.project.status, milestone.status)) {
      return errorResponse(
        c,
        409,
        'INVALID_STATE_TRANSITION',
        'Reminders can only be sent for milestones awaiting client review on open projects.',
      )
    }

    if (!detail.client.email || !detail.project.portalToken) {
      return errorResponse(
        c,
        409,
        'INVALID_STATE_TRANSITION',
        'Client email and portal link are required to send a reminder.',
      )
    }

    const template = buildMilestoneReminderEmail({
      workspaceName: tenant.organization.name,
      projectTitle: detail.project.title,
      milestoneTitle: milestone.title,
      amountMinor: milestone.amountMinor,
      currency: milestone.currency,
      note: body.note,
      portalUrl: `${getAppBaseUrl()}/p/${encodeURIComponent(detail.project.portalToken)}`,
    })

    return executeReminderSend({
      c,
      tenant,
      entityType: 'milestone',
      entityId: milestone.id,
      recipientEmail: detail.client.email,
      note: body.note,
      template,
      reminderRepo: reminderRepo(),
      emailPort: emailPort(),
      rateLimitPort: rateLimitPort(),
    })
  })

  app.post('/v1/projects/:id/change-orders/:changeOrderId/remind', async (c) => {
    const tenant = c.get('tenant')
    const unverified = requireVerifiedEmailResponse(c, tenant)
    if (unverified) return unverified

    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) return parsedProjectId.response

    const parsedChangeOrderId = parseUuidParam(c, 'changeOrderId', 'change order')
    if (!parsedChangeOrderId.ok) return parsedChangeOrderId.response

    const body = await parseOptionalReminderBody(c)
    if (!body.ok) return body.response

    const detail = await projectRepo().findDetailById(tenant.organizationId, parsedProjectId.id)
    if (!detail) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Project not found.')
    }

    const changeOrder = detail.changeOrders.find((co) => co.id === parsedChangeOrderId.id)
    if (!changeOrder) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Change order not found.')
    }

    if (!canRemindChangeOrder(detail.project.status, changeOrder.status)) {
      return errorResponse(
        c,
        409,
        'INVALID_STATE_TRANSITION',
        'Reminders can only be sent for change orders awaiting client approval on open projects.',
      )
    }

    if (!detail.client.email || !detail.project.portalToken) {
      return errorResponse(
        c,
        409,
        'INVALID_STATE_TRANSITION',
        'Client email and portal link are required to send a reminder.',
      )
    }

    const template = buildChangeOrderReminderEmail({
      workspaceName: tenant.organization.name,
      projectTitle: detail.project.title,
      changeOrderTitle: changeOrder.title,
      amountDeltaMinor: changeOrder.amountDeltaMinor,
      daysDelta: changeOrder.daysDelta,
      currency: changeOrder.currency,
      note: body.note,
      portalUrl: `${getAppBaseUrl()}/p/${encodeURIComponent(detail.project.portalToken)}`,
    })

    return executeReminderSend({
      c,
      tenant,
      entityType: 'change_order',
      entityId: changeOrder.id,
      recipientEmail: detail.client.email,
      note: body.note,
      template,
      reminderRepo: reminderRepo(),
      emailPort: emailPort(),
      rateLimitPort: rateLimitPort(),
    })
  })

  app.post('/v1/invoices/:id/remind', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can send invoice reminders.',
      )
    }

    const unverified = requireVerifiedEmailResponse(c, tenant)
    if (unverified) return unverified

    const parsedInvoiceId = parseUuidParam(c, 'id', 'invoice')
    if (!parsedInvoiceId.ok) return parsedInvoiceId.response

    const body = await parseOptionalReminderBody(c)
    if (!body.ok) return body.response

    const detail = await invoiceRepo().findDetailById(tenant.organizationId, parsedInvoiceId.id)
    if (!detail) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Invoice not found.')
    }

    if (!canRemindInvoice(detail.invoice.status)) {
      return errorResponse(
        c,
        409,
        'INVALID_STATE_TRANSITION',
        'Reminders can only be sent for sent or overdue invoices.',
      )
    }

    if (!detail.client.email || !detail.project?.portalToken) {
      return errorResponse(
        c,
        409,
        'INVALID_STATE_TRANSITION',
        'Only project-linked invoices with a client email and portal link can send reminders.',
      )
    }

    const isOverdue = isInvoiceOverdueAt(detail.invoice.status, detail.invoice.dueDate)
    const template = buildInvoiceReminderEmail({
      workspaceName: tenant.organization.name,
      projectTitle: detail.project.title,
      invoiceNumber: detail.invoice.invoiceNumber,
      totalMinor: detail.invoice.totalMinor,
      currency: detail.invoice.currency as CurrencyCode,
      dueDate: detail.invoice.dueDate ? detail.invoice.dueDate.toISOString().slice(0, 10) : null,
      isOverdue,
      note: body.note,
      portalUrl: `${getAppBaseUrl()}/p/${encodeURIComponent(detail.project.portalToken)}/invoices/${encodeURIComponent(detail.invoice.id)}`,
    })

    return executeReminderSend({
      c,
      tenant,
      entityType: 'invoice',
      entityId: detail.invoice.id,
      recipientEmail: detail.client.email,
      note: body.note,
      template,
      reminderRepo: reminderRepo(),
      emailPort: emailPort(),
      rateLimitPort: rateLimitPort(),
    })
  })
}
