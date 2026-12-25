import { randomUUID } from 'node:crypto'
import { PaymentProviderError } from '@hex/adapters'
import {
  BILLING_ACTION_RATE_LIMIT,
  type BillingSummary,
  type ConnectSummary,
  getPlanLimits,
} from '@hex/core/billing'
import type { BillingPort, ConnectPaymentPort, PaymentPort, RateLimitPort } from '@hex/core/ports'
import { hasAdminRole } from '@hex/core/schemas'
import type { BillingRepository } from '@hex/db'
import { checkRateLimitSafe, computeRetryAfterSeconds, getAppBaseUrl } from '../services'
import { type ApiHono, errorResponse, parseEmptyJsonBody, readBoundedBodyText } from './helpers'
import { WEBHOOK_MAX_BODY_BYTES } from './webhooks'

function asConnectPaymentPort(port: PaymentPort | null): ConnectPaymentPort | null {
  if (!port) return null
  const candidate = port as Partial<ConnectPaymentPort>
  if (
    candidate.enabled === true &&
    typeof candidate.createConnectAccount === 'function' &&
    typeof candidate.createConnectOnboardingLink === 'function' &&
    typeof candidate.createConnectLoginLink === 'function' &&
    typeof candidate.verifyConnectWebhookEvent === 'function'
  ) {
    return candidate as ConnectPaymentPort
  }
  return null
}

function isOwnerRole(roles: readonly string[]): boolean {
  return roles.includes('owner')
}

export function registerBillingRoutes(
  app: ApiHono,
  billingRepo: () => BillingRepository,
  billingPort: () => BillingPort | null,
  rateLimitPort: () => RateLimitPort,
  paymentPort: () => PaymentPort | null = () => null,
) {
  async function checkBillingRateLimit(
    c: Parameters<typeof errorResponse>[0],
    organizationId: string,
  ) {
    const result = await checkRateLimitSafe(
      rateLimitPort(),
      `billing:action:${organizationId}`,
      BILLING_ACTION_RATE_LIMIT.limit,
      BILLING_ACTION_RATE_LIMIT.windowSeconds,
    )
    if (result.allowed) return null
    c.header('Retry-After', String(computeRetryAfterSeconds(result.resetAtMs)))
    return errorResponse(c, 429, 'RATE_LIMITED', 'Too many billing requests. Try again later.')
  }

  app.get('/v1/billing', async (c) => {
    const tenant = c.get('tenant')
    const repo = billingRepo()
    const [state, usage] = await Promise.all([
      repo.getBillingState(tenant.organizationId),
      repo.getUsageCounts(tenant.organizationId),
    ])
    const billing = billingPort()

    const summary: BillingSummary = {
      plan: state.plan,
      subscriptionStatus: state.subscriptionStatus,
      trialEndsAt: state.trialEndsAt ? state.trialEndsAt.toISOString() : null,
      currentPeriodEnd: state.currentPeriodEnd ? state.currentPeriodEnd.toISOString() : null,
      activeProjectCount: usage.activeProjectCount,
      limits: getPlanLimits(state),
      billingEnabled: Boolean(billing?.enabled),
    }

    c.header('Cache-Control', 'no-store')
    return c.json(summary)
  })

  app.post('/v1/billing/checkout', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can upgrade billing.',
      )
    }

    const bodyCheck = await parseEmptyJsonBody(c)
    if (!bodyCheck.ok) {
      return bodyCheck.response
    }

    const limited = await checkBillingRateLimit(c, tenant.organizationId)
    if (limited) return limited

    const billing = billingPort()
    if (!billing || !billing.enabled) {
      return errorResponse(
        c,
        503,
        'BILLING_UNAVAILABLE',
        'Subscription billing is not currently configured.',
      )
    }

    const repo = billingRepo()
    const state = await repo.getBillingState(tenant.organizationId)
    const billingUrl = `${getAppBaseUrl()}/dashboard/settings/billing`

    let session: Awaited<ReturnType<BillingPort['createCheckoutSession']>>
    try {
      session = await billing.createCheckoutSession({
        organizationId: tenant.organizationId,
        organizationName: tenant.organization.name,
        customerId: state.stripeCustomerId,
        customerEmail: tenant.userEmail,
        successUrl: `${billingUrl}?upgraded=1`,
        cancelUrl: billingUrl,
        idempotencyKey: `billing:checkout:${tenant.organizationId}:${randomUUID()}`,
      })
    } catch (err) {
      if (err instanceof PaymentProviderError) {
        console.error('[hex:billing:error]', { status: err.status ?? 503 })
        return errorResponse(
          c,
          503,
          'BILLING_UNAVAILABLE',
          'Unable to start billing checkout right now. Please try again later.',
        )
      }
      throw err
    }

    if (!state.stripeCustomerId && session.customerId) {
      await repo.saveCustomerId(tenant.organizationId, session.customerId).catch(() => {
        console.warn('[hex:billing:customer_save_failed]')
      })
    }

    c.header('Cache-Control', 'no-store')
    return c.json({ checkoutUrl: session.checkoutUrl })
  })

  app.post('/v1/billing/portal', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can manage billing.',
      )
    }

    const bodyCheck = await parseEmptyJsonBody(c)
    if (!bodyCheck.ok) {
      return bodyCheck.response
    }

    const limited = await checkBillingRateLimit(c, tenant.organizationId)
    if (limited) return limited

    const billing = billingPort()
    if (!billing || !billing.enabled) {
      return errorResponse(
        c,
        503,
        'BILLING_UNAVAILABLE',
        'Subscription billing is not currently configured.',
      )
    }

    const state = await billingRepo().getBillingState(tenant.organizationId)
    if (!state.stripeCustomerId) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        'No billing account is linked to this workspace yet.',
      )
    }

    let portal: Awaited<ReturnType<BillingPort['createPortalSession']>>
    try {
      portal = await billing.createPortalSession({
        customerId: state.stripeCustomerId,
        returnUrl: `${getAppBaseUrl()}/dashboard/settings/billing`,
      })
    } catch (err) {
      if (err instanceof PaymentProviderError) {
        console.error('[hex:billing:error]', { status: err.status ?? 503 })
        return errorResponse(
          c,
          503,
          'BILLING_UNAVAILABLE',
          'Unable to open the billing portal right now. Please try again later.',
        )
      }
      throw err
    }

    c.header('Cache-Control', 'no-store')
    return c.json({ portalUrl: portal.portalUrl })
  })

  app.get('/v1/billing/connect/status', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can view payout settings.',
      )
    }

    const repo = billingRepo()
    const connect = repo.getConnectState
      ? await repo.getConnectState(tenant.organizationId)
      : {
          accountId: null,
          status: 'not_connected' as const,
          chargesEnabled: false,
          payoutsEnabled: false,
          updatedAt: null,
        }

    const summary: ConnectSummary = {
      configured: asConnectPaymentPort(paymentPort()) !== null,
      accountId: connect.accountId,
      status: connect.status,
      chargesEnabled: connect.chargesEnabled,
      payoutsEnabled: connect.payoutsEnabled,
    }
    c.header('Cache-Control', 'no-store')
    return c.json(summary)
  })

  app.post('/v1/billing/connect/onboarding', async (c) => {
    const tenant = c.get('tenant')
    if (!isOwnerRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only the workspace owner can connect a Stripe payout account.',
      )
    }

    const bodyCheck = await parseEmptyJsonBody(c)
    if (!bodyCheck.ok) {
      return bodyCheck.response
    }

    const limited = await checkBillingRateLimit(c, tenant.organizationId)
    if (limited) return limited

    const payments = asConnectPaymentPort(paymentPort())
    if (!payments) {
      return errorResponse(
        c,
        503,
        'PAYMENT_UNAVAILABLE',
        'Stripe Connect payouts are not currently configured.',
      )
    }

    const repo = billingRepo()
    if (!repo.getConnectState || !repo.saveConnectAccount) {
      return errorResponse(c, 503, 'PAYMENT_UNAVAILABLE', 'Stripe Connect storage unavailable.')
    }

    const existing = await repo.getConnectState(tenant.organizationId)
    let accountId = existing.accountId

    try {
      if (!accountId) {
        const created = await payments.createConnectAccount({
          organizationId: tenant.organizationId,
          email: tenant.userEmail,
          businessName: tenant.organization.name,
          idempotencyKey: `connect:account:${tenant.organizationId}`,
        })
        const saved = await repo.saveConnectAccount(
          tenant.organizationId,
          created.accountId,
          tenant.userId,
        )
        accountId = saved.accountId
      }

      const billingUrl = `${getAppBaseUrl()}/dashboard/settings/billing`
      const link = await payments.createConnectOnboardingLink({
        accountId,
        returnUrl: `${billingUrl}?connect=return`,
        refreshUrl: `${billingUrl}?connect=refresh`,
      })

      c.header('Cache-Control', 'no-store')
      return c.json({ url: link.url })
    } catch (err) {
      if (err instanceof PaymentProviderError) {
        console.error('[hex:connect:error]', { status: err.status ?? 503 })
        return errorResponse(
          c,
          503,
          'PAYMENT_UNAVAILABLE',
          'Unable to start Stripe Connect onboarding right now. Please try again later.',
        )
      }
      throw err
    }
  })

  app.post('/v1/billing/connect/login-link', async (c) => {
    const tenant = c.get('tenant')
    if (!isOwnerRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only the workspace owner can open the Stripe payout dashboard.',
      )
    }

    const bodyCheck = await parseEmptyJsonBody(c)
    if (!bodyCheck.ok) {
      return bodyCheck.response
    }

    const limited = await checkBillingRateLimit(c, tenant.organizationId)
    if (limited) return limited

    const payments = asConnectPaymentPort(paymentPort())
    if (!payments) {
      return errorResponse(
        c,
        503,
        'PAYMENT_UNAVAILABLE',
        'Stripe Connect payouts are not currently configured.',
      )
    }

    const repo = billingRepo()
    const connect = repo.getConnectState ? await repo.getConnectState(tenant.organizationId) : null
    if (!connect?.accountId) {
      return errorResponse(
        c,
        409,
        'CONNECT_NOT_CONNECTED',
        'Connect a Stripe account before opening the payout dashboard.',
      )
    }

    try {
      const link = await payments.createConnectLoginLink(connect.accountId)
      c.header('Cache-Control', 'no-store')
      return c.json({ url: link.url })
    } catch (err) {
      if (err instanceof PaymentProviderError) {
        console.error('[hex:connect:error]', { status: err.status ?? 503 })
        return errorResponse(
          c,
          503,
          'PAYMENT_UNAVAILABLE',
          'Unable to open the Stripe payout dashboard right now. Please try again later.',
        )
      }
      throw err
    }
  })
}

export function registerBillingWebhookRoutes(
  app: ApiHono,
  billingRepo: () => BillingRepository,
  billingPort: () => BillingPort | null,
) {
  app.post('/webhooks/stripe-billing', async (c) => {
    const billing = billingPort()
    if (!billing || !billing.enabled) {
      return errorResponse(
        c,
        503,
        'BILLING_UNAVAILABLE',
        'Stripe billing webhook handling is not currently configured.',
      )
    }

    const readResult = await readBoundedBodyText(c, WEBHOOK_MAX_BODY_BYTES)
    if (!readResult.ok) {
      if (readResult.reason === 'too_large') {
        return errorResponse(c, 413, 'VALIDATION_ERROR', 'Webhook payload is too large.')
      }
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Failed to read webhook body.')
    }

    const signature = c.req.header('stripe-signature') ?? ''
    const event = billing.verifyWebhookEvent(readResult.text, signature)
    if (event.type === 'ignored') {
      return c.json({ received: true, ignored: true })
    }

    const result = await billingRepo().applySubscriptionWebhook({
      eventId: event.eventId,
      eventType: event.type,
      eventCreatedAt: event.eventCreatedAt,
      organizationId: event.organizationId,
      customerId: event.customerId,
      subscriptionId: event.subscriptionId,
      status: event.status,
      currentPeriodEnd: event.currentPeriodEnd,
    })

    if (
      !result.applied &&
      (result.reason === 'not_found' || result.reason === 'customer_mismatch')
    ) {
      console.warn('[hex:billing:webhook_skipped]', {
        eventType: event.type,
        reason: result.reason,
      })
    }

    return c.json({
      received: true,
      applied: result.applied,
      ...(result.reason ? { reason: result.reason } : {}),
    })
  })
}

export function registerConnectWebhookRoutes(
  app: ApiHono,
  billingRepo: () => BillingRepository,
  paymentPort: () => PaymentPort | null,
) {
  app.post('/webhooks/stripe-connect', async (c) => {
    const payments = asConnectPaymentPort(paymentPort())
    if (!payments) {
      return errorResponse(
        c,
        503,
        'PAYMENT_UNAVAILABLE',
        'Stripe Connect webhook handling is not currently configured.',
      )
    }

    const readResult = await readBoundedBodyText(c, WEBHOOK_MAX_BODY_BYTES)
    if (!readResult.ok) {
      if (readResult.reason === 'too_large') {
        return errorResponse(c, 413, 'VALIDATION_ERROR', 'Webhook payload is too large.')
      }
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Failed to read webhook body.')
    }

    const signature = c.req.header('stripe-signature') ?? ''
    const event = payments.verifyConnectWebhookEvent(readResult.text, signature)
    if (event.type !== 'account.updated') {
      return c.json({ received: true, ignored: true })
    }

    if (!event.accountId) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        'Stripe Connect webhook payload is missing account ID.',
      )
    }

    const repo = billingRepo()
    if (!repo.applyConnectWebhook) {
      return errorResponse(c, 503, 'PAYMENT_UNAVAILABLE', 'Stripe Connect storage unavailable.')
    }

    const result = await repo.applyConnectWebhook({
      eventId: event.eventId,
      eventCreatedAt: event.eventCreatedAt,
      organizationId: event.organizationId,
      accountId: event.accountId,
      chargesEnabled: event.chargesEnabled ?? false,
      payoutsEnabled: event.payoutsEnabled ?? false,
      detailsSubmitted: event.detailsSubmitted,
      disabledReason: event.disabledReason,
    })

    if (
      !result.applied &&
      (result.reason === 'not_found' || result.reason === 'account_mismatch')
    ) {
      console.warn('[hex:connect:webhook_skipped]', {
        eventType: event.type,
        reason: result.reason,
      })
    }

    return c.json({
      received: true,
      applied: result.applied,
      ...(result.reason ? { reason: result.reason } : {}),
    })
  })
}
