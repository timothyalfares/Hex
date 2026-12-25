import { randomUUID } from 'node:crypto'
import {
  PaymentProviderError,
  PaymentWebhookSignatureError,
  StripeBillingAdapter,
  StripePaymentAdapter,
} from '@hex/adapters'
import { canWriteWorkspace } from '@hex/core/billing'
import { CurrencyCodeSchema, InvalidMoneyAmountError } from '@hex/core/money'
import type {
  BillingPort,
  ConnectPaymentPort,
  EmailPort,
  PaymentPort,
  RateLimitPort,
  StoragePort,
} from '@hex/core/ports'
import { InvalidStateTransitionError } from '@hex/core/states'
import {
  type BillingRepository,
  type ChangeOrderRepository,
  type ClientRepository,
  type DashboardRepository,
  DrizzleBillingRepository,
  DrizzleChangeOrderRepository,
  DrizzleClientRepository,
  DrizzleDashboardRepository,
  DrizzleInvoiceRepository,
  DrizzleMilestoneRepository,
  DrizzlePortalRepository,
  DrizzleProjectRepository,
  DrizzleReminderRepository,
  DrizzleTeamRepository,
  DrizzleWorkspaceRepository,
  type InvoiceRepository,
  type MilestoneRepository,
  type PortalRepository,
  type ProjectRepository,
  type ReminderRepository,
  RepoError,
  type TeamRepository,
  type WorkspaceRepository,
  formatSafeDbError,
  pingDb,
} from '@hex/db'
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { getTrustedOrigins } from './auth'
import { getDb } from './db'
import {
  registerBillingRoutes,
  registerBillingWebhookRoutes,
  registerConnectWebhookRoutes,
} from './routes/billing'
import { registerChangeOrderRoutes } from './routes/change-orders'
import { registerClientRoutes } from './routes/clients'
import { registerDashboardRoutes } from './routes/dashboard'
import { type AppVariables, errorResponse } from './routes/helpers'
import { registerInvoiceRoutes } from './routes/invoices'
import { registerMilestoneRoutes } from './routes/milestones'
import { registerProjectRoutes } from './routes/projects'
import { applyPortalSecurityHeaders, registerPublicPortalRoutes } from './routes/public-portal'
import { registerReminderRoutes } from './routes/reminders'
import { registerTeamRoutes } from './routes/team'
import { registerWebhookRoutes } from './routes/webhooks'
import { registerPublicLogoRoutes, registerWorkspaceRoutes } from './routes/workspace'
import {
  PORTAL_GET_RATE_LIMIT,
  PORTAL_POST_RATE_LIMIT,
  type StorageDriver,
  checkRateLimitSafe,
  computeRetryAfterSeconds,
  extractClientIp,
  getEmailPort,
  getRateLimitPort,
  getStorageDriver,
  getStoragePort,
  isBillingConfigured,
} from './services'
import { type TenantResolution, resolveTenantFromHeaders } from './session'

function createDefaultPaymentPort(): ConnectPaymentPort | null {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim()
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
  if (!secretKey || !webhookSecret) {
    return null
  }
  const connectWebhookSecret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim() || undefined
  return new StripePaymentAdapter({ secretKey, webhookSecret, connectWebhookSecret })
}

function createDefaultBillingPort(): BillingPort | null {
  if (!isBillingConfigured()) {
    return null
  }
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim() ?? ''
  const priceId = process.env.STRIPE_STUDIO_PRICE_ID?.trim() ?? ''
  const webhookSecret = process.env.STRIPE_BILLING_WEBHOOK_SECRET?.trim() ?? ''
  return new StripeBillingAdapter({ secretKey, priceId, webhookSecret })
}

export interface ApiAppDeps {
  resolveTenant: (headers: Headers) => Promise<TenantResolution>
  clientRepo: () => ClientRepository
  dashboardRepo: () => DashboardRepository
  workspaceRepo: () => WorkspaceRepository
  billingRepo: () => BillingRepository
  projectRepo: () => ProjectRepository
  reminderRepo: () => ReminderRepository
  milestoneRepo: () => MilestoneRepository
  changeOrderRepo: () => ChangeOrderRepository
  invoiceRepo: () => InvoiceRepository
  portalRepo: () => PortalRepository
  teamRepo: () => TeamRepository
  paymentPort: () => PaymentPort | null
  billingPort: () => BillingPort | null
  emailPort: () => EmailPort
  rateLimitPort: () => RateLimitPort
  storagePort: () => StoragePort
  storageDriver: () => StorageDriver
  checkDb: () => Promise<boolean>
  trustedOrigins: string[]
}

export function createApiApp(overrides?: Partial<ApiAppDeps>) {
  const deps: ApiAppDeps = {
    resolveTenant: overrides?.resolveTenant ?? resolveTenantFromHeaders,
    clientRepo: overrides?.clientRepo ?? (() => new DrizzleClientRepository(getDb())),
    dashboardRepo: overrides?.dashboardRepo ?? (() => new DrizzleDashboardRepository(getDb())),
    workspaceRepo: overrides?.workspaceRepo ?? (() => new DrizzleWorkspaceRepository(getDb())),
    billingRepo: overrides?.billingRepo ?? (() => new DrizzleBillingRepository(getDb())),
    projectRepo: overrides?.projectRepo ?? (() => new DrizzleProjectRepository(getDb())),
    reminderRepo: overrides?.reminderRepo ?? (() => new DrizzleReminderRepository(getDb())),
    milestoneRepo: overrides?.milestoneRepo ?? (() => new DrizzleMilestoneRepository(getDb())),
    changeOrderRepo:
      overrides?.changeOrderRepo ?? (() => new DrizzleChangeOrderRepository(getDb())),
    invoiceRepo: overrides?.invoiceRepo ?? (() => new DrizzleInvoiceRepository(getDb())),
    portalRepo: overrides?.portalRepo ?? (() => new DrizzlePortalRepository(getDb())),
    teamRepo: overrides?.teamRepo ?? (() => new DrizzleTeamRepository(getDb())),
    paymentPort: overrides?.paymentPort ?? createDefaultPaymentPort,
    billingPort: overrides?.billingPort ?? createDefaultBillingPort,
    emailPort: overrides?.emailPort ?? getEmailPort,
    rateLimitPort: overrides?.rateLimitPort ?? getRateLimitPort,
    storagePort: overrides?.storagePort ?? getStoragePort,
    storageDriver: overrides?.storageDriver ?? getStorageDriver,
    checkDb:
      overrides?.checkDb ??
      (async () => {
        try {
          return await pingDb(getDb())
        } catch {
          return false
        }
      }),
    trustedOrigins: overrides?.trustedOrigins ?? getTrustedOrigins(),
  }

  const app = new Hono<{ Variables: AppVariables }>().basePath('/api')
  const REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,128}$/

  app.use('*', async (c, next) => {
    const incoming = c.req.header('x-request-id')?.trim()
    const requestId = incoming && REQUEST_ID_RE.test(incoming) ? incoming : randomUUID()
    c.set('requestId', requestId)
    c.header('x-request-id', requestId)
    await next()
  })

  app.onError((err, c) => {
    const requestId = c.get('requestId')
    if (requestId) {
      c.header('x-request-id', requestId)
    }
    if (c.req.path === '/api/public/portal' || c.req.path.startsWith('/api/public/portal/')) {
      applyPortalSecurityHeaders(c)
    }
    if (err instanceof RepoError) {
      return errorResponse(c, err.status, err.code, err.message)
    }
    if (err instanceof InvalidStateTransitionError) {
      return errorResponse(c, 409, 'INVALID_STATE_TRANSITION', err.message)
    }
    if (err instanceof InvalidMoneyAmountError) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', err.message)
    }
    if (err instanceof PaymentWebhookSignatureError) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', err.message)
    }
    if (err instanceof PaymentProviderError) {
      console.error('[hex:payment:error]', { requestId, status: err.status ?? 503 })
      return errorResponse(
        c,
        503,
        'PAYMENT_UNAVAILABLE',
        'Unable to start checkout right now. Please try again later.',
      )
    }
    console.error('[hex:api:error]', { requestId, ...formatSafeDbError(err) })
    return errorResponse(c, 500, 'INTERNAL_ERROR', 'An unexpected error occurred.')
  })

  app.get('/health', async (c) => {
    const base = {
      status: 'ok',
      service: 'hex-api',
      timestamp: new Date().toISOString(),
      version: '0.1.0',
    }
    if (c.req.query('check') === 'db') {
      const dbOk = await deps.checkDb()
      if (!dbOk) {
        return c.json({ ...base, status: 'degraded', db: 'error' }, 503)
      }
      return c.json({ ...base, db: 'ok' }, 200)
    }
    return c.json(base, 200)
  })

  app.get('/v1/meta', (c) => {
    return c.json({
      app: 'Hex',
      currencies: CurrencyCodeSchema.options,
      phases: [
        { id: 0, name: 'Foundation & AI Engineering Workflow', status: 'complete' },
        {
          id: 1,
          name: 'Milestone Sign-Off, Change Orders, Triggered Billing & Client Portal',
          status: 'complete',
        },
        {
          id: 2,
          name: 'Team Roles, Password Recovery, Trial Guardrails & Studio Subscriptions',
          status: 'complete',
        },
        {
          id: 3,
          name: 'Baseline Proposals, Durable Reminders & Optional AWS Deploy',
          status: 'planned',
        },
      ],
    })
  })

  // Protected /api/v1/* routes: CSRF origin check + live tenant membership verification.
  const csrfMiddleware = csrf({ origin: deps.trustedOrigins })
  app.use('/v1/*', async (c, next) => {
    if (c.req.path === '/api/v1/meta') {
      return next()
    }

    c.header('Cache-Control', 'no-store')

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
      const secFetchSite = c.req.header('sec-fetch-site')?.toLowerCase()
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

    const isMutating =
      method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE'
    const isBillingAction =
      c.req.path === '/api/v1/billing/checkout' ||
      c.req.path === '/api/v1/billing/portal' ||
      c.req.path.startsWith('/api/v1/billing/connect/')
    const isLeaveOrRemoveMember =
      method === 'DELETE' && c.req.path.startsWith('/api/v1/team/members/')
    if (isMutating && !isBillingAction && !isLeaveOrRemoveMember) {
      const billingState = await deps
        .billingRepo()
        .getBillingState(resolution.tenant.organizationId)
      c.set('billingState', billingState)
      if (!canWriteWorkspace(billingState, new Date())) {
        return errorResponse(
          c,
          402,
          'TRIAL_EXPIRED',
          'Your trial has expired or your subscription is inactive. Upgrade to Studio to make changes.',
        )
      }
    }

    return next()
  })

  registerWorkspaceRoutes(app, deps.workspaceRepo, deps.storagePort, deps.storageDriver)
  registerPublicLogoRoutes(app, deps.storagePort, deps.storageDriver)
  registerBillingRoutes(
    app,
    deps.billingRepo,
    deps.billingPort,
    deps.rateLimitPort,
    deps.paymentPort,
  )
  registerClientRoutes(app, deps.clientRepo)
  registerDashboardRoutes(app, deps.dashboardRepo)
  registerProjectRoutes(app, deps.projectRepo, deps.billingRepo)
  registerMilestoneRoutes(
    app,
    deps.milestoneRepo,
    deps.projectRepo,
    deps.emailPort,
    deps.rateLimitPort,
  )
  registerChangeOrderRoutes(
    app,
    deps.changeOrderRepo,
    deps.projectRepo,
    deps.emailPort,
    deps.rateLimitPort,
  )
  registerInvoiceRoutes(app, deps.invoiceRepo, deps.emailPort, deps.rateLimitPort)
  registerReminderRoutes(
    app,
    deps.reminderRepo,
    deps.projectRepo,
    deps.invoiceRepo,
    deps.emailPort,
    deps.rateLimitPort,
  )
  registerTeamRoutes(app, deps.teamRepo, deps.emailPort, deps.rateLimitPort, deps.billingRepo)
  app.use('/public/portal/*', async (c, next) => {
    applyPortalSecurityHeaders(c)
    const method = c.req.method.toUpperCase()
    const isRead = method === 'GET' || method === 'HEAD'
    const policy = isRead ? PORTAL_GET_RATE_LIMIT : PORTAL_POST_RATE_LIMIT
    const ip = extractClientIp(c.req.raw.headers)
    const key = isRead ? `portal:get:${ip}` : `portal:post:${ip}`
    const result = await checkRateLimitSafe(
      deps.rateLimitPort(),
      key,
      policy.limit,
      policy.windowSeconds,
    )
    if (!result.allowed) {
      c.header('Retry-After', String(computeRetryAfterSeconds(result.resetAtMs)))
      return errorResponse(c, 429, 'RATE_LIMITED', 'Too many requests. Please try again shortly.')
    }
    return next()
  })

  registerPublicPortalRoutes(
    app,
    deps.portalRepo,
    deps.trustedOrigins,
    deps.paymentPort,
    deps.emailPort,
    deps.billingRepo,
  )
  registerWebhookRoutes(app, deps.portalRepo, deps.paymentPort, deps.invoiceRepo, deps.emailPort)
  registerBillingWebhookRoutes(app, deps.billingRepo, deps.billingPort)
  registerConnectWebhookRoutes(app, deps.billingRepo, deps.paymentPort)

  return app
}

export const apiApp = createApiApp()
