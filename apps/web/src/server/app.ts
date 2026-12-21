import { CurrencyCodeSchema } from '@hex/core/money'
import {
  type ApiErrorBody,
  type ApiErrorCode,
  ClientQuerySchema,
  CreateClientSchema,
  UpdateClientSchema,
  UpdateWorkspaceSettingsSchema,
  UuidParamSchema,
  WORKSPACE_SETTINGS_DEFAULTS,
  hasAdminRole,
} from '@hex/core/schemas'
import {
  ClientHasLinkedRecordsError,
  type ClientRepository,
  DrizzleClientRepository,
  DrizzleWorkspaceRepository,
  DuplicateClientEmailError,
  type WorkspaceRepository,
  formatSafeDbError,
} from '@hex/db'
import { type Context, Hono } from 'hono'
import { csrf } from 'hono/csrf'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { z } from 'zod'
import { getTrustedOrigins } from './auth'
import { getDb } from './db'
import { type TenantContext, type TenantResolution, resolveTenantFromHeaders } from './session'

export interface ApiAppDeps {
  resolveTenant: (headers: Headers) => Promise<TenantResolution>
  clientRepo: () => ClientRepository
  workspaceRepo: () => WorkspaceRepository
  trustedOrigins: string[]
}

type AppVariables = {
  tenant: TenantContext
}

function errorResponse(
  c: Context,
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string,
  fieldErrors?: Record<string, string[] | undefined>,
) {
  const body: ApiErrorBody = {
    error: {
      code,
      message,
      ...(fieldErrors ? { fieldErrors } : {}),
    },
  }
  return c.json(body, status)
}

function zodFieldErrors(error: z.ZodError): Record<string, string[] | undefined> {
  return error.flatten().fieldErrors
}

async function parseJsonBody(c: Context): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const data: unknown = await c.req.json()
    return { ok: true, data }
  } catch {
    return { ok: false }
  }
}

export function createApiApp(overrides?: Partial<ApiAppDeps>) {
  const deps: ApiAppDeps = {
    resolveTenant: overrides?.resolveTenant ?? resolveTenantFromHeaders,
    clientRepo: overrides?.clientRepo ?? (() => new DrizzleClientRepository(getDb())),
    workspaceRepo: overrides?.workspaceRepo ?? (() => new DrizzleWorkspaceRepository(getDb())),
    trustedOrigins: overrides?.trustedOrigins ?? getTrustedOrigins(),
  }

  const app = new Hono<{ Variables: AppVariables }>().basePath('/api')

  app.onError((err, c) => {
    console.error('[hex:api:error]', formatSafeDbError(err))
    return errorResponse(c, 500, 'INTERNAL_ERROR', 'An unexpected error occurred.')
  })

  app.get('/health', (c) => {
    return c.json({
      status: 'ok',
      service: 'hex-api',
      timestamp: new Date().toISOString(),
      version: '0.1.0',
    })
  })

  app.get('/v1/meta', (c) => {
    return c.json({
      app: 'Hex',
      currencies: CurrencyCodeSchema.options,
      phases: [
        { id: 0, name: 'Foundation & AI Engineering Workflow', status: 'complete' },
        {
          id: 1,
          name: 'Core Client Hub MVP (Booking, Proposals, Invoices, Portal)',
          status: 'in_progress',
        },
        { id: 2, name: 'Milestone Sign-Offs & Change Orders', status: 'planned' },
        { id: 3, name: 'AWS Production Deployment (RDS, S3, SQS, SES)', status: 'planned' },
      ],
    })
  })

  // Protected /api/v1/* routes: CSRF origin check + live tenant membership verification.
  const csrfMiddleware = csrf({ origin: deps.trustedOrigins })
  app.use('/v1/*', async (c, next) => {
    if (c.req.path === '/api/v1/meta') {
      return next()
    }

    const method = c.req.method.toUpperCase()
    if (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
      let csrfBlocked = false
      await csrfMiddleware(c, async () => {
        // Allowed by CSRF check
      }).catch(() => {
        csrfBlocked = true
      })
      if (csrfBlocked || c.res.status === 403) {
        return errorResponse(
          c,
          403,
          'CSRF_FORBIDDEN',
          'Cross-origin state-changing requests are not allowed.',
        )
      }
      // Double-check Origin header explicitly if present (defensive for test/proxy setups).
      const originHeader = c.req.header('origin')
      if (originHeader && !deps.trustedOrigins.includes(originHeader)) {
        return errorResponse(
          c,
          403,
          'CSRF_FORBIDDEN',
          'Cross-origin state-changing requests are not allowed.',
        )
      }
    }

    const resolution = await deps.resolveTenant(c.req.raw.headers)
    if (resolution.status === 'unauthenticated') {
      return errorResponse(c, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (resolution.status === 'no_active_workspace') {
      return errorResponse(
        c,
        403,
        'NO_ACTIVE_WORKSPACE',
        'Select or create a workspace to continue.',
      )
    }
    if (resolution.status === 'revoked') {
      return errorResponse(
        c,
        403,
        'WORKSPACE_ACCESS_REVOKED',
        'Your access to the active workspace has been revoked.',
      )
    }

    c.set('tenant', resolution.tenant)
    return next()
  })

  app.get('/v1/workspace', async (c) => {
    const tenant = c.get('tenant')
    const settingsRow = await deps.workspaceRepo().getSettings(tenant.organizationId)
    const settings = settingsRow ?? {
      id: null,
      organizationId: tenant.organizationId,
      ...WORKSPACE_SETTINGS_DEFAULTS,
      createdAt: null,
      updatedAt: null,
    }

    return c.json({
      organization: {
        id: tenant.organization.id,
        name: tenant.organization.name,
        slug: tenant.organization.slug,
        logo: tenant.organization.logo,
        createdAt: tenant.organization.createdAt,
      },
      settings,
      roles: tenant.roles,
    })
  })

  app.patch('/v1/workspace/settings', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can update settings.',
      )
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = UpdateWorkspaceSettingsSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid workspace settings.',
        zodFieldErrors(parsed.error),
      )
    }

    const settings = await deps
      .workspaceRepo()
      .upsertSettings(tenant.organizationId, tenant.userId, parsed.data)
    return c.json({ settings })
  })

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

    const result = await deps.clientRepo().list(tenant.organizationId, parsedQuery.data)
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

    try {
      const created = await deps
        .clientRepo()
        .create(tenant.organizationId, tenant.userId, parsed.data)
      return c.json({ client: created }, 201)
    } catch (error) {
      if (error instanceof DuplicateClientEmailError) {
        return errorResponse(c, 409, 'DUPLICATE_EMAIL', error.message)
      }
      throw error
    }
  })

  app.get('/v1/clients/:id', async (c) => {
    const tenant = c.get('tenant')
    const parsedId = UuidParamSchema.safeParse(c.req.param('id'))
    if (!parsedId.success) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Invalid client ID format.')
    }

    const found = await deps.clientRepo().findById(tenant.organizationId, parsedId.data)
    if (!found) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Client not found.')
    }

    return c.json({ client: found })
  })

  app.patch('/v1/clients/:id', async (c) => {
    const tenant = c.get('tenant')
    const parsedId = UuidParamSchema.safeParse(c.req.param('id'))
    if (!parsedId.success) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Invalid client ID format.')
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

    try {
      const updated = await deps
        .clientRepo()
        .update(tenant.organizationId, tenant.userId, parsedId.data, parsed.data)
      if (!updated) {
        return errorResponse(c, 404, 'NOT_FOUND', 'Client not found.')
      }
      return c.json({ client: updated })
    } catch (error) {
      if (error instanceof DuplicateClientEmailError) {
        return errorResponse(c, 409, 'DUPLICATE_EMAIL', error.message)
      }
      throw error
    }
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

    const parsedId = UuidParamSchema.safeParse(c.req.param('id'))
    if (!parsedId.success) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Invalid client ID format.')
    }

    try {
      const deleted = await deps
        .clientRepo()
        .delete(tenant.organizationId, tenant.userId, parsedId.data)
      if (!deleted) {
        return errorResponse(c, 404, 'NOT_FOUND', 'Client not found.')
      }
      return c.body(null, 204)
    } catch (error) {
      if (error instanceof ClientHasLinkedRecordsError) {
        return errorResponse(c, 409, 'CLIENT_HAS_LINKED_RECORDS', error.message)
      }
      throw error
    }
  })

  return app
}

export const apiApp = createApiApp()
