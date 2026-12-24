import { type CurrencyCode, CurrencyCodeSchema } from '@hex/core/money'
import type {
  CheckoutSessionResult,
  CreateCheckoutSessionInput,
  PaymentPort,
  VerifiedPaymentWebhookEvent,
} from '@hex/core/ports'
import {
  DEFAULT_STRIPE_API_BASE_URL,
  DEFAULT_TOLERANCE_SECONDS,
  PaymentProviderError,
  PaymentWebhookSignatureError,
  asRecord,
  asString,
  computeStripeSignatureHeader,
  verifyStripeWebhookEnvelope,
} from './stripe-webhook'

export { PaymentProviderError, PaymentWebhookSignatureError, computeStripeSignatureHeader }

export interface StripePaymentConfig {
  secretKey: string
  webhookSecret: string
  apiBaseUrl?: string
  toleranceSeconds?: number
  fetchFn?: typeof fetch
  nowMs?: () => number
}

function parseStripeCurrency(raw: unknown): CurrencyCode | undefined {
  if (typeof raw !== 'string') return undefined
  const parsed = CurrencyCodeSchema.safeParse(raw.toUpperCase())
  return parsed.success ? parsed.data : undefined
}

export class StripePaymentAdapter implements PaymentPort {
  private readonly secretKey: string
  private readonly webhookSecret: string
  private readonly apiBaseUrl: string
  private readonly toleranceSeconds: number
  private readonly fetchFn: typeof fetch
  private readonly nowMs: () => number

  constructor(config: StripePaymentConfig) {
    this.secretKey = config.secretKey
    this.webhookSecret = config.webhookSecret
    this.apiBaseUrl = (config.apiBaseUrl ?? DEFAULT_STRIPE_API_BASE_URL).replace(/\/+$/, '')
    this.toleranceSeconds = config.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS
    this.fetchFn = config.fetchFn ?? fetch
    this.nowMs = config.nowMs ?? Date.now
  }

  async createCheckoutSession(input: CreateCheckoutSessionInput): Promise<CheckoutSessionResult> {
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new PaymentProviderError('Checkout session amount must be a positive integer.')
    }

    const params = new URLSearchParams()
    params.set('mode', 'payment')
    params.set('success_url', input.successUrl)
    params.set('cancel_url', input.cancelUrl)
    params.set('client_reference_id', input.invoiceId)
    params.set('line_items[0][quantity]', '1')
    params.set('line_items[0][price_data][currency]', input.currency.toLowerCase())
    params.set('line_items[0][price_data][unit_amount]', String(input.amountMinor))
    params.set('line_items[0][price_data][product_data][name]', `Invoice ${input.invoiceNumber}`)
    params.set('metadata[organizationId]', input.organizationId)
    params.set('metadata[invoiceId]', input.invoiceId)
    params.set('payment_intent_data[metadata][organizationId]', input.organizationId)
    params.set('payment_intent_data[metadata][invoiceId]', input.invoiceId)
    if (input.customerEmail) {
      params.set('customer_email', input.customerEmail)
    }

    const res = await this.fetchFn(`${this.apiBaseUrl}/v1/checkout/sessions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.secretKey}`,
        'content-type': 'application/x-www-form-urlencoded',
        'idempotency-key': input.idempotencyKey,
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
    })

    const body = asRecord(await res.json().catch(() => null))
    if (!res.ok) {
      const stripeError = asRecord(body?.error)
      const message =
        asString(stripeError?.message) ?? `Stripe checkout request failed (${res.status}).`
      throw new PaymentProviderError(message, res.status)
    }

    const sessionId = asString(body?.id)
    const checkoutUrl = asString(body?.url)
    if (!sessionId || !checkoutUrl) {
      throw new PaymentProviderError(
        'Stripe response did not include a valid checkout session URL.',
      )
    }

    return { sessionId, checkoutUrl }
  }

  verifyWebhookEvent(rawBody: string, signatureHeader: string): VerifiedPaymentWebhookEvent {
    const { eventId, eventType, dataObj } = verifyStripeWebhookEnvelope(rawBody, signatureHeader, {
      webhookSecret: this.webhookSecret,
      toleranceSeconds: this.toleranceSeconds,
      nowMs: this.nowMs,
    })

    const metadata = asRecord(dataObj.metadata)
    const organizationId = asString(metadata?.organizationId)
    const invoiceId = asString(metadata?.invoiceId)
    const sessionId = asString(dataObj.id)

    if (eventType === 'checkout.session.completed' && dataObj.payment_status === 'paid') {
      const amountTotal =
        typeof dataObj.amount_total === 'number' && Number.isSafeInteger(dataObj.amount_total)
          ? dataObj.amount_total
          : undefined
      const currency = parseStripeCurrency(dataObj.currency)

      return {
        eventId,
        type: 'checkout.session.completed',
        sessionId,
        paymentIntentId: asString(dataObj.payment_intent),
        amountMinor: amountTotal,
        currency,
        organizationId,
        invoiceId,
      }
    }

    if (eventType === 'checkout.session.expired') {
      return {
        eventId,
        type: 'checkout.session.expired',
        sessionId,
        organizationId,
        invoiceId,
      }
    }

    return { eventId, type: 'ignored' }
  }
}
