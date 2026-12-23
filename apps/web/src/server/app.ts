import { CurrencyCodeSchema } from '@hex/core/money'
import { InvalidStateTransitionError } from '@hex/core/states'
import {
  type ChangeOrderRepository,
  type ClientRepository,
  DrizzleChangeOrderRepository,
  DrizzleClientRepository,
  DrizzleInvoiceRepository,
  DrizzleMilestoneRepository,
  DrizzlePortalRepository,
  DrizzleProjectRepository,
  DrizzleWorkspaceRepository,
  type InvoiceRepository,
  type MilestoneRepository,
  type PortalRepository,
  type ProjectRepository,
  RepoError,
  type WorkspaceRepository,
  formatSafeDbError,
} from '@hex/db'
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { getTrustedOrigins } from './auth'
import { getDb } from './db'
import { registerChangeOrderRoutes } from './routes/change-orders'
import { registerClientRoutes } from './routes/clients'
import { type AppVariables, errorResponse } from './routes/helpers'
import { registerInvoiceRoutes } from './routes/invoices'
import { registerMilestoneRoutes } from './routes/milestones'
import { registerProjectRoutes } from './routes/projects'
import { applyPortalSecurityHeaders, registerPublicPortalRoutes } from './routes/public-portal'
import { registerWorkspaceRoutes } from './routes/workspace'
import { type TenantResolution, resolveTenantFromHeaders } from './session'

export interface ApiAppDeps {
  resolveTenant: (headers: Headers) => Promise<TenantResolution>
  clientRepo: () => ClientRepository
  workspaceRepo: () => WorkspaceRepository
  projectRepo: () => ProjectRepository
  milestoneRepo: () => MilestoneRepository
  changeOrderRepo: () => ChangeOrderRepository
  invoiceRepo: () => InvoiceRepository
  portalRepo: () => PortalRepository
  trustedOrigins: string[]
}

export function createApiApp(overrides?: Partial<ApiAppDeps>) {
  const deps: ApiAppDeps = {
    resolveTenant: overrides?.resolveTenant ?? resolveTenantFromHeaders,
    clientRepo: overrides?.clientRepo ?? (() => new DrizzleClientRepository(getDb())),
    workspaceRepo: overrides?.workspaceRepo ?? (() => new DrizzleWorkspaceRepository(getDb())),
    projectRepo: overrides?.projectRepo ?? (() => new DrizzleProjectRepository(getDb())),
    milestoneRepo: overrides?.milestoneRepo ?? (() => new DrizzleMilestoneRepository(getDb())),
    changeOrderRepo:
      overrides?.changeOrderRepo ?? (() => new DrizzleChangeOrderRepository(getDb())),
    invoiceRepo: overrides?.invoiceRepo ?? (() => new DrizzleInvoiceRepository(getDb())),
    portalRepo: overrides?.portalRepo ?? (() => new DrizzlePortalRepository(getDb())),
    trustedOrigins: overrides?.trustedOrigins ?? getTrustedOrigins(),
  }

  const app = new Hono<{ Variables: AppVariables }>().basePath('/api')

  app.onError((err, c) => {
    if (c.req.path === '/api/public/portal' || c.req.path.startsWith('/api/public/portal/')) {
      applyPortalSecurityHeaders(c)
    }
    if (err instanceof RepoError) {
      return errorResponse(c, err.status, err.code, err.message)
    }
    if (err instanceof InvalidStateTransitionError) {
      return errorResponse(c, 409, 'INVALID_STATE_TRANSITION', err.message)
    }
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
      if (csrfBlocked) {
        return errorResponse(
          c,
          403,
          'CSRF_FORBIDDEN',
          'Cross-origin state-changing requests are not allowed.',
        )
      }
      // Double-check Origin and Sec-Fetch-Site headers explicitly (defensive for test/proxy setups).
      const originHeader = c.req.header('origin')
      const secFetchSite = c.req.header('sec-fetch-site')
      if (
        secFetchSite === 'cross-site' ||
        (originHeader && !deps.trustedOrigins.includes(originHeader))
      ) {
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

  registerWorkspaceRoutes(app, deps.workspaceRepo)
  registerClientRoutes(app, deps.clientRepo)
  registerProjectRoutes(app, deps.projectRepo)
  registerMilestoneRoutes(app, deps.milestoneRepo)
  registerChangeOrderRoutes(app, deps.changeOrderRepo)
  registerInvoiceRoutes(app, deps.invoiceRepo)
  registerPublicPortalRoutes(app, deps.portalRepo, deps.trustedOrigins)

  return app
}

export const apiApp = createApiApp()
