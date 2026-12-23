import { describe, expect, it, vi } from 'vitest'
import {
  MockPaymentAdapter,
  PaymentProviderError,
  PaymentWebhookSignatureError,
  StripePaymentAdapter,
  computeStripeSignatureHeader,
} from '../index'

const SECRET = 'whsec_test_123456789'
const NOW_MS = 1_700_000_000_000
const NOW_SEC = Math.floor(NOW_MS / 1000)

describe('StripePaymentAdapter', () => {
  it('creates a Stripe Checkout session with form-urlencoded body and Idempotency-Key', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'cs_test_123',
          url: 'https://checkout.stripe.com/c/pay/cs_test_123',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )

    const adapter = new StripePaymentAdapter({
      secretKey: 'sk_test_abc',
      webhookSecret: SECRET,
      fetchFn,
      nowMs: () => NOW_MS,
    })

    const result = await adapter.createCheckoutSession({
      organizationId: 'org_1',
      invoiceId: '11111111-1111-4111-8111-111111111111',
      invoiceNumber: 'INV-0001',
      amountMinor: 150_000,
      currency: 'AUD',
      customerEmail: 'jane@acme.test',
      successUrl: 'http://localhost:3000/p/tok?paid=1',
      cancelUrl: 'http://localhost:3000/p/tok',
      idempotencyKey: 'checkout:inv_1',
    })

    expect(result).toEqual({
      sessionId: 'cs_test_123',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_123',
    })

    const [url, init] = fetchFn.mock.calls[0] ?? []
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions')
    const headers = init?.headers as Record<string, string>
    expect(headers.authorization).toBe('Bearer sk_test_abc')
    expect(headers['idempotency-key']).toBe('checkout:inv_1')

    const body = new URLSearchParams(String(init?.body))
    expect(body.get('mode')).toBe('payment')
    expect(body.get('line_items[0][price_data][currency]')).toBe('aud')
    expect(body.get('line_items[0][price_data][unit_amount]')).toBe('150000')
    expect(body.get('metadata[organizationId]')).toBe('org_1')
    expect(body.get('customer_email')).toBe('jane@acme.test')
  })

  it('rejects non-positive amounts and surfaces Stripe API errors safely', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'Amount too small' } }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      }),
    )

    const adapter = new StripePaymentAdapter({
      secretKey: 'sk_test_abc',
      webhookSecret: SECRET,
      fetchFn,
    })

    await expect(
      adapter.createCheckoutSession({
        organizationId: 'org_1',
        invoiceId: '11111111-1111-4111-8111-111111111111',
        invoiceNumber: 'INV-0001',
        amountMinor: 0,
        currency: 'AUD',
        successUrl: 'http://localhost:3000/p/tok',
        cancelUrl: 'http://localhost:3000/p/tok',
        idempotencyKey: 'checkout:inv_0',
      }),
    ).rejects.toThrow(PaymentProviderError)
    expect(fetchFn).not.toHaveBeenCalled()

    await expect(
      adapter.createCheckoutSession({
        organizationId: 'org_1',
        invoiceId: '11111111-1111-4111-8111-111111111111',
        invoiceNumber: 'INV-0001',
        amountMinor: 10,
        currency: 'AUD',
        successUrl: 'http://localhost:3000/p/tok',
        cancelUrl: 'http://localhost:3000/p/tok',
        idempotencyKey: 'checkout:inv_10',
      }),
    ).rejects.toThrow('Amount too small')
  })

  it('verifies valid webhook signatures and maps completed/expired/ignored events', () => {
    const adapter = new StripePaymentAdapter({
      secretKey: 'sk_test_abc',
      webhookSecret: SECRET,
      nowMs: () => NOW_MS,
    })

    const completedPayload = JSON.stringify({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_1',
          payment_status: 'paid',
          payment_intent: 'pi_1',
          amount_total: 150_000,
          currency: 'aud',
          metadata: { organizationId: 'org_1', invoiceId: 'inv_1' },
        },
      },
    })
    const sig = computeStripeSignatureHeader(completedPayload, SECRET, NOW_SEC)
    expect(adapter.verifyWebhookEvent(completedPayload, sig)).toEqual({
      eventId: 'evt_1',
      type: 'checkout.session.completed',
      sessionId: 'cs_1',
      paymentIntentId: 'pi_1',
      amountMinor: 150_000,
      currency: 'AUD',
      organizationId: 'org_1',
      invoiceId: 'inv_1',
    })

    const expiredPayload = JSON.stringify({
      id: 'evt_2',
      type: 'checkout.session.expired',
      data: {
        object: {
          id: 'cs_2',
          metadata: { organizationId: 'org_1', invoiceId: 'inv_2' },
        },
      },
    })
    expect(
      adapter.verifyWebhookEvent(
        expiredPayload,
        computeStripeSignatureHeader(expiredPayload, SECRET, NOW_SEC),
      ),
    ).toEqual({
      eventId: 'evt_2',
      type: 'checkout.session.expired',
      sessionId: 'cs_2',
      organizationId: 'org_1',
      invoiceId: 'inv_2',
    })

    const unpaidPayload = JSON.stringify({
      id: 'evt_3',
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_3', payment_status: 'unpaid' } },
    })
    expect(
      adapter.verifyWebhookEvent(
        unpaidPayload,
        computeStripeSignatureHeader(unpaidPayload, SECRET, NOW_SEC),
      ),
    ).toEqual({ eventId: 'evt_3', type: 'ignored' })
  })

  it('rejects tampered payloads, expired timestamps, and malformed/missing headers', () => {
    const adapter = new StripePaymentAdapter({
      secretKey: 'sk_test_abc',
      webhookSecret: SECRET,
      nowMs: () => NOW_MS,
      toleranceSeconds: 300,
    })

    const payload = JSON.stringify({ id: 'evt_1', type: 'ping', data: { object: {} } })
    const validSig = computeStripeSignatureHeader(payload, SECRET, NOW_SEC)
    const staleSig = computeStripeSignatureHeader(payload, SECRET, NOW_SEC - 301)

    expect(() => adapter.verifyWebhookEvent(`${payload} `, validSig)).toThrow(
      PaymentWebhookSignatureError,
    )
    expect(() => adapter.verifyWebhookEvent(payload, staleSig)).toThrow(
      PaymentWebhookSignatureError,
    )
    expect(() => adapter.verifyWebhookEvent(payload, '')).toThrow(PaymentWebhookSignatureError)
    expect(() => adapter.verifyWebhookEvent(payload, 't=abc,v1=deadbeef')).toThrow(
      PaymentWebhookSignatureError,
    )
  })
})

describe('MockPaymentAdapter', () => {
  it('creates deterministic mock checkout sessions and verifies mock webhook secrets', async () => {
    const adapter = new MockPaymentAdapter({ webhookSecret: 'test_secret' })

    const session = await adapter.createCheckoutSession({
      organizationId: 'org_1',
      invoiceId: '11111111-1111-4111-8111-111111111111',
      invoiceNumber: 'INV-0001',
      amountMinor: 5000,
      currency: 'USD',
      successUrl: 'http://localhost:3000/p/tok?paid=1',
      cancelUrl: 'http://localhost:3000/p/tok',
      idempotencyKey: 'checkout:mock_1',
    })
    expect(session.sessionId).toBe('cs_mock_111111111111')
    expect(session.checkoutUrl).toContain('session_id=cs_mock_111111111111')

    const eventPayload = JSON.stringify({
      eventId: 'evt_mock_1',
      type: 'checkout.session.completed',
      amountMinor: 5000,
      currency: 'USD',
      organizationId: 'org_1',
      invoiceId: '11111111-1111-4111-8111-111111111111',
    })
    expect(adapter.verifyWebhookEvent(eventPayload, 'test_secret').eventId).toBe('evt_mock_1')
    expect(() => adapter.verifyWebhookEvent(eventPayload, 'wrong')).toThrow(
      PaymentWebhookSignatureError,
    )
  })
})
