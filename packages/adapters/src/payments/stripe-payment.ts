import { createHmac, timingSafeEqual } from 'node:crypto'
import { type CurrencyCode, CurrencyCodeSchema } from '@hex/core/money'
import type {
  CheckoutSessionResult,
  CreateCheckoutSessionInput,
  PaymentPort,
  VerifiedPaymentWebhookEvent,
} from '@hex/core/ports'

export class PaymentWebhookSignatureError extends Error {
  constructor(message = 'Invalid payment webhook signature.') {
    super(message)
    this.name = 'PaymentWebhookSignatureError'
  }
}

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message)
    this.name = 'PaymentProviderError'
  }
}

export interface StripePaymentConfig {
  secretKey: string
  webhookSecret: string
  apiBaseUrl?: string
  toleranceSeconds?: number
  fetchFn?: typeof fetch
  nowMs?: () => number
}

const DEFAULT_STRIPE_API_BASE_URL = 'https://api.stripe.com'
const DEFAULT_TOLERANCE_SECONDS = 300

export function computeStripeSignatureHeader(
  rawBody: string,
  webhookSecret: string,
  timestampSec: number,
): string {
  const sig = createHmac('sha256', webhookSecret).update(`${timestampSec}.${rawBody}`).digest('hex')
  return `t=${timestampSec},v1=${sig}`
}

function constantTimeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) {
    return false
  }
  return timingSafeEqual(bufA, bufB)
}

function parseStripeCurrency(raw: unknown): CurrencyCode | undefined {
  if (typeof raw !== 'string') return undefined
  const parsed = CurrencyCodeSchema.safeParse(raw.toUpperCase())
  return parsed.success ? parsed.data : undefined
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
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
    const trimmedHeader = signatureHeader.trim()
    if (!trimmedHeader) {
      throw new PaymentWebhookSignatureError('Missing Stripe-Signature header.')
    }

    let timestampStr: string | undefined
    const v1Signatures: string[] = []
    for (const part of trimmedHeader.split(',')) {
      const eqIdx = part.indexOf('=')
      if (eqIdx === -1) continue
      const key = part.slice(0, eqIdx).trim()
      const value = part.slice(eqIdx + 1).trim()
      if (key === 't' && !timestampStr) {
        timestampStr = value
      } else if (key === 'v1' && value.length > 0) {
        v1Signatures.push(value)
      }
    }

    if (!timestampStr || !/^\d+$/.test(timestampStr) || v1Signatures.length === 0) {
      throw new PaymentWebhookSignatureError('Malformed Stripe-Signature header.')
    }

    const timestampSec = Number(timestampStr)
    const nowSec = Math.floor(this.nowMs() / 1000)
    if (Math.abs(nowSec - timestampSec) > this.toleranceSeconds) {
      throw new PaymentWebhookSignatureError('Stripe webhook timestamp outside tolerance window.')
    }

    const expectedSig = createHmac('sha256', this.webhookSecret)
      .update(`${timestampStr}.${rawBody}`)
      .digest('hex')
    const matched = v1Signatures.some((sig) => constantTimeHexEqual(sig, expectedSig))
    if (!matched) {
      throw new PaymentWebhookSignatureError('Stripe webhook signature mismatch.')
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(rawBody)
    } catch {
      throw new PaymentWebhookSignatureError('Stripe webhook payload is not valid JSON.')
    }

    const event = asRecord(parsed)
    const eventId = asString(event?.id)
    const eventType = asString(event?.type)
    const dataObj = asRecord(asRecord(event?.data)?.object)
    if (!eventId || !eventType || !dataObj) {
      throw new PaymentWebhookSignatureError('Stripe webhook payload is missing required fields.')
    }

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
