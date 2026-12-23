import { timingSafeEqual } from 'node:crypto'
import type {
  CheckoutSessionResult,
  CreateCheckoutSessionInput,
  PaymentPort,
  VerifiedPaymentWebhookEvent,
} from '@hex/core/ports'
import { PaymentProviderError, PaymentWebhookSignatureError } from './stripe-payment'

export interface MockPaymentConfig {
  webhookSecret?: string
}

const DEFAULT_MOCK_WEBHOOK_SECRET = 'mock_webhook_secret'

export class MockPaymentAdapter implements PaymentPort {
  private readonly webhookSecret: string

  constructor(config: MockPaymentConfig = {}) {
    this.webhookSecret = config.webhookSecret ?? DEFAULT_MOCK_WEBHOOK_SECRET
  }

  async createCheckoutSession(input: CreateCheckoutSessionInput): Promise<CheckoutSessionResult> {
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new PaymentProviderError('Checkout session amount must be a positive integer.')
    }

    const sessionId = `cs_mock_${input.invoiceId.replace(/-/g, '').slice(0, 12)}`
    const url = new URL(input.successUrl)
    url.searchParams.set('session_id', sessionId)
    return { sessionId, checkoutUrl: url.toString() }
  }

  verifyWebhookEvent(rawBody: string, signatureHeader: string): VerifiedPaymentWebhookEvent {
    const provided = Buffer.from(signatureHeader, 'utf8')
    const expected = Buffer.from(this.webhookSecret, 'utf8')
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      throw new PaymentWebhookSignatureError('Mock webhook signature mismatch.')
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(rawBody)
    } catch {
      throw new PaymentWebhookSignatureError('Mock webhook payload is not valid JSON.')
    }

    const event = parsed as Partial<VerifiedPaymentWebhookEvent>
    if (!event.eventId || !event.type) {
      throw new PaymentWebhookSignatureError('Mock webhook payload is missing required fields.')
    }
    return event as VerifiedPaymentWebhookEvent
  }
}
