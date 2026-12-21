import {
  ClientQuerySchema,
  CreateClientSchema,
  UpdateClientSchema,
  hasAdminRole,
} from '@hex/core/schemas'
import type { ClientRepository } from '@hex/db'
import {
  type ApiHono,
  errorResponse,
  parseJsonBody,
  parseUuidParam,
  zodFieldErrors,
} from './helpers'

export function registerClientRoutes(app: ApiHono, clientRepo: () => ClientRepository) {
  app.get('/v1/clients', async (c) => {
    const tenant = c.get('tenant')
    const parsedQuery = ClientQuerySchema.safeParse({
      q: c.req.query('q'),
      limit: c.req.query('limit'),
      offset: c.req.query('offset'),
    })

    if (!parsedQuery.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        'Invalid client query parameters.',
        zodFieldErrors(parsedQuery.error),
      )
    }

    const result = await clientRepo().list(tenant.organizationId, parsedQuery.data)
    return c.json(result)
  })

  app.post('/v1/clients', async (c) => {
    const tenant = c.get('tenant')
    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = CreateClientSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid client details.',
        zodFieldErrors(parsed.error),
      )
    }

    const created = await clientRepo().create(tenant.organizationId, tenant.userId, parsed.data)
    return c.json({ client: created }, 201)
  })

  app.get('/v1/clients/:id', async (c) => {
    const tenant = c.get('tenant')
    const parsedId = parseUuidParam(c, 'id', 'client')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const found = await clientRepo().findById(tenant.organizationId, parsedId.id)
    if (!found) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Client not found.')
    }

    return c.json({ client: found })
  })

  app.patch('/v1/clients/:id', async (c) => {
    const tenant = c.get('tenant')
    const parsedId = parseUuidParam(c, 'id', 'client')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = UpdateClientSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid client update.',
        zodFieldErrors(parsed.error),
      )
    }

    const updated = await clientRepo().update(
      tenant.organizationId,
      tenant.userId,
      parsedId.id,
      parsed.data,
    )
    if (!updated) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Client not found.')
    }
    return c.json({ client: updated })
  })

  app.delete('/v1/clients/:id', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can delete clients.',
      )
    }

    const parsedId = parseUuidParam(c, 'id', 'client')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const deleted = await clientRepo().delete(tenant.organizationId, tenant.userId, parsedId.id)
    if (!deleted) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Client not found.')
    }
    return c.body(null, 204)
  })
}
