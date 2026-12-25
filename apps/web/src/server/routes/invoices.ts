import { getPlanLimits } from '@hex/core/billing'
import { buildInvoiceIssuedEmail, buildPaymentReceiptEmail } from '@hex/core/emails'
import {
  CreateProjectInvoiceSchema,
  InvoiceQuerySchema,
  MarkInvoicePaidSchema,
} from '@hex/core/invoices'
import type { CurrencyCode } from '@hex/core/money'
import type { EmailPort, RateLimitPort } from '@hex/core/ports'
import { hasAdminRole } from '@hex/core/schemas'
import { type InvoiceRepository, MAX_CSV_EXPORT_ROWS, buildInvoiceCsv } from '@hex/db'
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

export function registerInvoiceRoutes(
  app: ApiHono,
  invoiceRepo: () => InvoiceRepository,
  emailPort?: () => EmailPort,
  rateLimitPort?: () => RateLimitPort,
) {
  app.get('/v1/invoices', async (c) => {
    const tenant = c.get('tenant')
    const parsed = InvoiceQuerySchema.safeParse(c.req.query())
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid invoice query parameters.',
        zodFieldErrors(parsed.error),
      )
    }

    const result = await invoiceRepo().list(tenant.organizationId, parsed.data)
    return c.json(result)
  })

  // Register export.csv before :id so Hono does not treat "export.csv" as an invoice ID.
  app.get('/v1/invoices/export.csv', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can export invoices.',
      )
    }

    const rows = await invoiceRepo().listForCsv(tenant.organizationId)
    const truncated = rows.length >= MAX_CSV_EXPORT_ROWS
    const csv = buildInvoiceCsv(rows)
    return new Response(csv, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="hex-invoices.csv"',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        ...(truncated ? { 'x-export-truncated': 'true' } : {}),
      },
    })
  })

  app.get('/v1/invoices/:id', async (c) => {
    const tenant = c.get('tenant')
    const parsedId = parseUuidParam(c, 'id', 'invoice')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const detail = await invoiceRepo().findDetailById(tenant.organizationId, parsedId.id)
    if (!detail) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Invoice not found.')
    }
    return c.json(detail)
  })

  app.post('/v1/projects/:id/invoices', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can create invoices.',
      )
    }

    const parsedProjectId = parseUuidParam(c, 'id', 'project')
    if (!parsedProjectId.ok) {
      return parsedProjectId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = CreateProjectInvoiceSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid invoice details.',
        zodFieldErrors(parsed.error),
      )
    }

    const result = await invoiceRepo().createFromProject(
      tenant.organizationId,
      parsedProjectId.id,
      tenant.userId,
      parsed.data,
    )
    return c.json(result, 201)
  })

  app.post('/v1/invoices/:id/issue', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can issue invoices.',
      )
    }

    const parsedId = parseUuidParam(c, 'id', 'invoice')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const unverified = requireVerifiedEmailResponse(c, tenant)
    if (unverified) return unverified

    const updated = await invoiceRepo().issue(tenant.organizationId, parsedId.id, tenant.userId)
    if (emailPort && updated.status !== 'paid') {
      await runNotificationBestEffort('invoice.issued', async () => {
        const repo = invoiceRepo()
        if (typeof repo.findDetailById !== 'function') return
        const detail = await repo.findDetailById(tenant.organizationId, updated.id)
        if (!detail?.client.email || !detail.project?.portalToken) return
        const template = buildInvoiceIssuedEmail({
          workspaceName: tenant.organization.name,
          projectTitle: detail.project.title,
          invoiceNumber: updated.invoiceNumber,
          totalMinor: updated.totalMinor,
          currency: updated.currency as CurrencyCode,
          dueDate: updated.dueDate ? updated.dueDate.toISOString().slice(0, 10) : null,
          portalUrl: `${getAppBaseUrl()}/p/${encodeURIComponent(detail.project.portalToken)}`,
        })
        if (rateLimitPort) {
          const billingState = c.get('billingState')
          await sendDirectOutboundEmailWithGuard({
            emailVerified: tenant.userEmailVerified,
            organizationId: tenant.organizationId,
            input: { to: detail.client.email, replyTo: tenant.userEmail, ...template },
            emailPort: emailPort(),
            rateLimitPort: rateLimitPort(),
            eventName: 'invoice.issued',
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
    return c.json({ invoice: updated })
  })

  app.post('/v1/invoices/:id/mark-paid', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can mark invoices as paid.',
      )
    }

    const parsedId = parseUuidParam(c, 'id', 'invoice')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = MarkInvoicePaidSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid payment details.',
        zodFieldErrors(parsed.error),
      )
    }

    const result = await invoiceRepo().markPaid(
      tenant.organizationId,
      parsedId.id,
      tenant.userId,
      parsed.data,
    )
    if (emailPort) {
      await runNotificationBestEffort('invoice.paid', async () => {
        const repo = invoiceRepo()
        if (typeof repo.findDetailById !== 'function') return
        const detail = await repo.findDetailById(tenant.organizationId, result.invoice.id)
        if (!detail?.client.email || !detail.project?.portalToken) return
        const template = buildPaymentReceiptEmail({
          workspaceName: tenant.organization.name,
          projectTitle: detail.project.title,
          invoiceNumber: result.invoice.invoiceNumber,
          amountMinor: result.payment.amountMinor,
          currency: result.payment.currency as CurrencyCode,
          portalUrl: `${getAppBaseUrl()}/p/${encodeURIComponent(detail.project.portalToken)}`,
        })
        if (rateLimitPort) {
          const billingState = c.get('billingState')
          await sendDirectOutboundEmailWithGuard({
            emailVerified: tenant.userEmailVerified,
            organizationId: tenant.organizationId,
            input: { to: detail.client.email, replyTo: tenant.userEmail, ...template },
            emailPort: emailPort(),
            rateLimitPort: rateLimitPort(),
            eventName: 'invoice.paid',
            limits: billingState ? getPlanLimits(billingState) : undefined,
          })
          return
        }
        if (!tenant.userEmailVerified) return
        await emailPort().sendEmail({
          to: detail.client.email,
          replyTo: tenant.userEmail,
          ...template,
        })
      })
    }
    return c.json(result)
  })

  app.post('/v1/invoices/:id/void', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can void invoices.',
      )
    }

    const parsedId = parseUuidParam(c, 'id', 'invoice')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const updated = await invoiceRepo().voidInvoice(
      tenant.organizationId,
      parsedId.id,
      tenant.userId,
    )
    return c.json({ invoice: updated })
  })
}
