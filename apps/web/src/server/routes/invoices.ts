import {
  CreateProjectInvoiceSchema,
  InvoiceQuerySchema,
  MarkInvoicePaidSchema,
} from '@hex/core/invoices'
import { hasAdminRole } from '@hex/core/schemas'
import { type InvoiceRepository, buildInvoiceCsv } from '@hex/db'
import {
  type ApiHono,
  errorResponse,
  parseJsonBody,
  parseUuidParam,
  zodFieldErrors,
} from './helpers'

export function registerInvoiceRoutes(app: ApiHono, invoiceRepo: () => InvoiceRepository) {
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
    const csv = buildInvoiceCsv(rows)
    return new Response(csv, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="hex-invoices.csv"',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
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

    const updated = await invoiceRepo().issue(tenant.organizationId, parsedId.id, tenant.userId)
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
