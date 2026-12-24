import type { SubscriptionStatus } from '@hex/core/billing'
import type {
  BillingCheckoutResult,
  BillingPort,
  BillingPortalResult,
  CreateBillingCheckoutInput,
  CreateBillingPortalInput,
  VerifiedBillingWebhookEvent,
} from '@hex/core/ports'
import {
  DEFAULT_STRIPE_API_BASE_URL,
  DEFAULT_TOLERANCE_SECONDS,
  PaymentProviderError,
  PaymentWebhookSignatureError,
  asRecord,
  asString,
  verifyStripeWebhookEnvelope,
} from '../payments/stripe-webhook'

export interface StripeBillingConfig {
  secretKey: string
  priceId: string
  webhookSecret: string
  apiBaseUrl?: string
  toleranceSeconds?: number
  fetchFn?: typeof fetch
  nowMs?: () => number
}

function mapStripeSubscriptionStatus(raw: unknown): SubscriptionStatus | undefined {
  switch (raw) {
    case 'active':
      return 'active'
    case 'trialing':
      return 'trialing'
    case 'past_due':
    case 'unpaid':
    case 'incomplete':
    case 'paused':
      return 'past_due'
    case 'canceled':
    case 'incomplete_expired':
      return 'canceled'
    default:
      return undefined
  }
}

function extractUnixDate(value: unknown): Date | null | undefined {
  if (value === null) return null
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return new Date(value * 1000)
  }
  return undefined
}

function extractCurrentPeriodEnd(dataObj: Record<string, unknown>): Date | null | undefined {
  const direct = extractUnixDate(dataObj.current_period_end)
  if (direct !== undefined) return direct
  const items = asRecord(dataObj.items)
  const itemData = Array.isArray(items?.data) ? items.data : undefined
  const firstItem = itemData ? asRecord(itemData[0]) : null
  return extractUnixDate(firstItem?.current_period_end)
}

export class StripeBillingAdapter implements BillingPort {
  readonly enabled = true

  private readonly secretKey: string
  private readonly priceId: string
  private readonly webhookSecret: string
  private readonly apiBaseUrl: string
  private readonly toleranceSeconds: number
  private readonly fetchFn: typeof fetch
  private readonly nowMs: () => number

  constructor(config: StripeBillingConfig) {
    if (!config.secretKey.trim() || !config.priceId.trim() || !config.webhookSecret.trim()) {
      throw new Error('StripeBillingAdapter requires secretKey, priceId, and webhookSecret.')
    }
    this.secretKey = config.secretKey.trim()
    this.priceId = config.priceId.trim()
    this.webhookSecret = config.webhookSecret.trim()
    this.apiBaseUrl = (config.apiBaseUrl ?? DEFAULT_STRIPE_API_BASE_URL).replace(/\/+$/, '')
    this.toleranceSeconds = config.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS
    this.fetchFn = config.fetchFn ?? fetch
    this.nowMs = config.nowMs ?? Date.now
  }

  private async postForm(
    path: string,
    params: URLSearchParams,
    idempotencyKey?: string,
  ): Promise<Record<string, unknown>> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.secretKey}`,
      'content-type': 'application/x-www-form-urlencoded',
    }
    if (idempotencyKey) {
      headers['idempotency-key'] = idempotencyKey
    }

    const res = await this.fetchFn(`${this.apiBaseUrl}${path}`, {
      method: 'POST',
      headers,
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
    })

    const body = asRecord(await res.json().catch(() => null))
    if (!res.ok) {
      const stripeError = asRecord(body?.error)
      const message =
        asString(stripeError?.message) ?? `Stripe billing request failed (${res.status}).`
      throw new PaymentProviderError(message, res.status)
    }
    if (!body) {
      throw new PaymentProviderError('Stripe billing response was not valid JSON.')
    }
    return body
  }

  async createCheckoutSession(input: CreateBillingCheckoutInput): Promise<BillingCheckoutResult> {
    const params = new URLSearchParams()
    params.set('mode', 'subscription')
    params.set('success_url', input.successUrl)
    params.set('cancel_url', input.cancelUrl)
    params.set('client_reference_id', input.organizationId)
    params.set('line_items[0][price]', this.priceId)
    params.set('line_items[0][quantity]', '1')
    params.set('metadata[organizationId]', input.organizationId)
    params.set('metadata[organizationName]', input.organizationName)
    params.set('subscription_data[metadata][organizationId]', input.organizationId)
    if (input.customerId) {
      params.set('customer', input.customerId)
    } else if (input.customerEmail) {
      params.set('customer_email', input.customerEmail)
    }

    const body = await this.postForm('/v1/checkout/sessions', params, input.idempotencyKey)
    const sessionId = asString(body.id)
    const checkoutUrl = asString(body.url)
    if (!sessionId || !checkoutUrl) {
      throw new PaymentProviderError(
        'Stripe response did not include a valid billing checkout session URL.',
      )
    }
    const customerId = asString(body.customer)
    return {
      sessionId,
      checkoutUrl,
      ...(customerId ? { customerId } : {}),
    }
  }

  async createPortalSession(input: CreateBillingPortalInput): Promise<BillingPortalResult> {
    if (!input.customerId.trim()) {
      throw new PaymentProviderError('Stripe customer ID is required to open the billing portal.')
    }
    const params = new URLSearchParams()
    params.set('customer', input.customerId)
    params.set('return_url', input.returnUrl)

    const body = await this.postForm('/v1/billing_portal/sessions', params)
    const portalUrl = asString(body.url)
    if (!portalUrl) {
      throw new PaymentProviderError(
        'Stripe response did not include a valid billing portal session URL.',
      )
    }
    return { portalUrl }
  }

  verifyWebhookEvent(rawBody: string, signatureHeader: string): VerifiedBillingWebhookEvent {
    const { eventId, eventType, eventCreated, dataObj } = verifyStripeWebhookEnvelope(
      rawBody,
      signatureHeader,
      {
        webhookSecret: this.webhookSecret,
        toleranceSeconds: this.toleranceSeconds,
        nowMs: this.nowMs,
      },
    )

    if (eventCreated === undefined) {
      throw new PaymentWebhookSignatureError('Stripe webhook payload is missing event timestamp.')
    }
    const eventCreatedAt = new Date(eventCreated * 1000)
    const metadata = asRecord(dataObj.metadata)

    if (eventType === 'checkout.session.completed') {
      if (dataObj.mode !== 'subscription') {
        return { eventId, type: 'ignored', eventCreatedAt }
      }
      const paid =
        dataObj.payment_status === 'paid' || dataObj.payment_status === 'no_payment_required'
      if (!paid) {
        return { eventId, type: 'ignored', eventCreatedAt }
      }
      return {
        eventId,
        type: 'checkout.session.completed',
        eventCreatedAt,
        organizationId: asString(metadata?.organizationId) ?? asString(dataObj.client_reference_id),
        customerId: asString(dataObj.customer),
        subscriptionId: asString(dataObj.subscription),
        status: 'active',
      }
    }

    if (
      eventType === 'customer.subscription.created' ||
      eventType === 'customer.subscription.updated' ||
      eventType === 'customer.subscription.deleted'
    ) {
      const status =
        eventType === 'customer.subscription.deleted'
          ? 'canceled'
          : mapStripeSubscriptionStatus(dataObj.status)
      return {
        eventId,
        type: eventType,
        eventCreatedAt,
        organizationId: asString(metadata?.organizationId),
        customerId: asString(dataObj.customer),
        subscriptionId: asString(dataObj.id),
        ...(status ? { status } : {}),
        currentPeriodEnd: extractCurrentPeriodEnd(dataObj),
      }
    }

    if (eventType === 'invoice.payment_failed') {
      const parentSubDetails = asRecord(asRecord(dataObj.parent)?.subscription_details)
      const legacySubDetails = asRecord(dataObj.subscription_details)
      const subMetadata =
        asRecord(parentSubDetails?.metadata) ?? asRecord(legacySubDetails?.metadata) ?? metadata
      return {
        eventId,
        type: 'invoice.payment_failed',
        eventCreatedAt,
        organizationId: asString(subMetadata?.organizationId),
        customerId: asString(dataObj.customer),
        subscriptionId: asString(dataObj.subscription) ?? asString(parentSubDetails?.subscription),
        status: 'past_due',
      }
    }

    return { eventId, type: 'ignored', eventCreatedAt }
  }
}
