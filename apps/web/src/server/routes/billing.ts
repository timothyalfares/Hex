import { randomUUID } from 'node:crypto'
import { PaymentProviderError } from '@hex/adapters'
import { BILLING_ACTION_RATE_LIMIT, type BillingSummary, getPlanLimits } from '@hex/core/billing'
import type { BillingPort, RateLimitPort } from '@hex/core/ports'
import { hasAdminRole } from '@hex/core/schemas'
import type { BillingRepository } from '@hex/db'
import { checkRateLimitSafe, computeRetryAfterSeconds, getAppBaseUrl } from '../services'
import { type ApiHono, errorResponse, parseEmptyJsonBody, readBoundedBodyText } from './helpers'
import { WEBHOOK_MAX_BODY_BYTES } from './webhooks'

export function registerBillingRoutes(
  app: ApiHono,
  billingRepo: () => BillingRepository,
  billingPort: () => BillingPort | null,
  rateLimitPort: () => RateLimitPort,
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
