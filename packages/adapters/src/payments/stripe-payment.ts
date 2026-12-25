import { type CurrencyCode, CurrencyCodeSchema } from '@hex/core/money'
import type {
  CheckoutSessionResult,
  ConnectAccountResult,
  ConnectLinkResult,
  ConnectPaymentPort,
  CreateCheckoutSessionInput,
  CreateConnectAccountInput,
  CreateConnectOnboardingLinkInput,
  VerifiedConnectWebhookEvent,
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
  connectWebhookSecret?: string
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

function mapConnectAccountResponse(body: Record<string, unknown> | null): ConnectAccountResult {
  const accountId = asString(body?.id)
  if (!accountId) {
    throw new PaymentProviderError('Stripe response did not include a valid account ID.')
  }
  const requirements = asRecord(body?.requirements)
  return {
    accountId,
    chargesEnabled: body?.charges_enabled === true,
    payoutsEnabled: body?.payouts_enabled === true,
    detailsSubmitted: body?.details_submitted === true,
    disabledReason: asString(requirements?.disabled_reason) ?? null,
  }
}

function assertHttpsUrl(raw: unknown, context: string): string {
  const url = asString(raw)
  if (!url || !url.startsWith('https://')) {
    throw new PaymentProviderError(`Stripe response did not include a valid HTTPS ${context}.`)
  }
  return url
}

export class StripePaymentAdapter implements ConnectPaymentPort {
  readonly enabled: boolean
  private readonly secretKey: string
  private readonly webhookSecret: string
  private readonly connectWebhookSecret: string | undefined
  private readonly apiBaseUrl: string
  private readonly toleranceSeconds: number
  private readonly fetchFn: typeof fetch
  private readonly nowMs: () => number

  constructor(config: StripePaymentConfig) {
    this.secretKey = config.secretKey
    this.webhookSecret = config.webhookSecret
    this.connectWebhookSecret = config.connectWebhookSecret
    this.enabled = Boolean(config.secretKey.trim())
    this.apiBaseUrl = (config.apiBaseUrl ?? DEFAULT_STRIPE_API_BASE_URL).replace(/\/+$/, '')
    this.toleranceSeconds = config.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS
    this.fetchFn = config.fetchFn ?? fetch
    this.nowMs = config.nowMs ?? Date.now
  }

  private async stripePost(
    path: string,
    params: URLSearchParams,
    idempotencyKey?: string,
  ): Promise<Record<string, unknown> | null> {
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
      const message = asString(stripeError?.message) ?? `Stripe request failed (${res.status}).`
      throw new PaymentProviderError(message, res.status)
    }
    return body
  }

  private async stripeGet(path: string): Promise<Record<string, unknown> | null> {
    const res = await this.fetchFn(`${this.apiBaseUrl}${path}`, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${this.secretKey}`,
      },
      signal: AbortSignal.timeout(10_000),
    })
    const body = asRecord(await res.json().catch(() => null))
    if (!res.ok) {
      const stripeError = asRecord(body?.error)
      const message = asString(stripeError?.message) ?? `Stripe request failed (${res.status}).`
      throw new PaymentProviderError(message, res.status)
    }
    return body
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
    if (input.destinationAccountId) {
      params.set('payment_intent_data[transfer_data][destination]', input.destinationAccountId)
    }
    if (input.applicationFeeMinor !== undefined) {
      if (
        !Number.isSafeInteger(input.applicationFeeMinor) ||
        input.applicationFeeMinor < 0 ||
        input.applicationFeeMinor >= input.amountMinor
      ) {
        throw new PaymentProviderError(
          'Application fee must be a non-negative integer smaller than the invoice amount.',
        )
      }
      if (input.applicationFeeMinor > 0) {
        params.set('payment_intent_data[application_fee_amount]', String(input.applicationFeeMinor))
      }
    }

    const body = await this.stripePost('/v1/checkout/sessions', params, input.idempotencyKey)
    const sessionId = asString(body?.id)
    const checkoutUrl = asString(body?.url)
    if (!sessionId || !checkoutUrl) {
      throw new PaymentProviderError(
        'Stripe response did not include a valid checkout session URL.',
      )
    }

    return { sessionId, checkoutUrl }
  }

  async createConnectAccount(input: CreateConnectAccountInput): Promise<ConnectAccountResult> {
    const params = new URLSearchParams()
    params.set('type', 'express')
    params.set('capabilities[card_payments][requested]', 'true')
    params.set('capabilities[transfers][requested]', 'true')
    params.set('metadata[organizationId]', input.organizationId)
    if (input.email) {
      params.set('email', input.email)
    }
    if (input.country) {
      params.set('country', input.country.toUpperCase())
    }
    if (input.businessName) {
      params.set('business_profile[name]', input.businessName)
    }
    const body = await this.stripePost('/v1/accounts', params, input.idempotencyKey)
    return mapConnectAccountResponse(body)
  }

  async createConnectOnboardingLink(
    input: CreateConnectOnboardingLinkInput,
  ): Promise<ConnectLinkResult> {
    const params = new URLSearchParams()
    params.set('account', input.accountId)
    params.set('type', 'account_onboarding')
    params.set('return_url', input.returnUrl)
    params.set('refresh_url', input.refreshUrl)
    const body = await this.stripePost('/v1/account_links', params)
    return { url: assertHttpsUrl(body?.url, 'onboarding URL') }
  }

  async createConnectLoginLink(accountId: string): Promise<ConnectLinkResult> {
    const body = await this.stripePost(
      `/v1/accounts/${encodeURIComponent(accountId)}/login_links`,
      new URLSearchParams(),
    )
    return { url: assertHttpsUrl(body?.url, 'dashboard login URL') }
  }

  async getConnectAccountStatus(accountId: string): Promise<ConnectAccountResult> {
    const body = await this.stripeGet(`/v1/accounts/${encodeURIComponent(accountId)}`)
    return mapConnectAccountResponse(body)
  }

  verifyConnectWebhookEvent(rawBody: string, signatureHeader: string): VerifiedConnectWebhookEvent {
    if (!this.connectWebhookSecret) {
      throw new PaymentWebhookSignatureError('Stripe Connect webhook secret is not configured.')
    }
    const { eventId, eventType, eventCreated, dataObj } = verifyStripeWebhookEnvelope(
      rawBody,
      signatureHeader,
      {
        webhookSecret: this.connectWebhookSecret,
        toleranceSeconds: this.toleranceSeconds,
        nowMs: this.nowMs,
      },
    )
    const eventCreatedAt = new Date((eventCreated ?? Math.floor(this.nowMs() / 1000)) * 1000)
    if (eventType !== 'account.updated') {
      return { eventId, type: 'ignored', eventCreatedAt }
    }
    const metadata = asRecord(dataObj.metadata)
    const requirements = asRecord(dataObj.requirements)
    return {
      eventId,
      type: 'account.updated',
      eventCreatedAt,
      organizationId: asString(metadata?.organizationId),
      accountId: asString(dataObj.id),
      chargesEnabled: dataObj.charges_enabled === true,
      payoutsEnabled: dataObj.payouts_enabled === true,
      detailsSubmitted: dataObj.details_submitted === true,
      disabledReason: asString(requirements?.disabled_reason) ?? null,
    }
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
