import { describe, expect, it, vi } from 'vitest'
import {
  PaymentProviderError,
  PaymentWebhookSignatureError,
  StripeBillingAdapter,
  computeStripeSignatureHeader,
} from '../index'

const SECRET = 'whsec_billing_test_123'
const NOW_MS = 1_700_000_000_000
const NOW_SEC = Math.floor(NOW_MS / 1000)
const PERIOD_END_SEC = NOW_SEC + 30 * 86_400

function makeAdapter(fetchFn?: typeof fetch) {
  return new StripeBillingAdapter({
    secretKey: 'sk_test_billing',
    priceId: 'price_studio_4900',
    webhookSecret: SECRET,
    fetchFn,
    nowMs: () => NOW_MS,
  })
}

describe('StripeBillingAdapter', () => {
  it('validates required constructor config', () => {
    expect(
      () =>
        new StripeBillingAdapter({
          secretKey: '',
          priceId: 'price_1',
          webhookSecret: SECRET,
        }),
    ).toThrow(/requires secretKey/)
  })

  it('creates a subscription checkout session with existing customerId or customerEmail', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'cs_sub_1',
            url: 'https://checkout.stripe.com/c/pay/cs_sub_1',
            customer: 'cus_123',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'cs_sub_2',
            url: 'https://checkout.stripe.com/c/pay/cs_sub_2',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )

    const adapter = makeAdapter(fetchFn)
    expect(adapter.enabled).toBe(true)

    const first = await adapter.createCheckoutSession({
      organizationId: 'org_1',
      organizationName: 'Acme Studio',
      customerEmail: 'owner@acme.test',
      successUrl: 'https://app.hex.test/dashboard/settings/billing?upgraded=1',
      cancelUrl: 'https://app.hex.test/dashboard/settings/billing',
      idempotencyKey: 'billing:org_1:1',
    })
    expect(first).toEqual({
      sessionId: 'cs_sub_1',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_sub_1',
      customerId: 'cus_123',
    })

    const [url1, init1] = fetchFn.mock.calls[0] ?? []
    expect(url1).toBe('https://api.stripe.com/v1/checkout/sessions')
    const headers1 = init1?.headers as Record<string, string>
    expect(headers1['idempotency-key']).toBe('billing:org_1:1')
    const body1 = new URLSearchParams(String(init1?.body))
    expect(body1.get('mode')).toBe('subscription')
    expect(body1.get('line_items[0][price]')).toBe('price_studio_4900')
    expect(body1.get('metadata[organizationId]')).toBe('org_1')
    expect(body1.get('subscription_data[metadata][organizationId]')).toBe('org_1')
    expect(body1.get('customer_email')).toBe('owner@acme.test')

    await adapter.createCheckoutSession({
      organizationId: 'org_1',
      organizationName: 'Acme Studio',
      customerId: 'cus_123',
      customerEmail: 'owner@acme.test',
      successUrl: 'https://app.hex.test/dashboard/settings/billing?upgraded=1',
      cancelUrl: 'https://app.hex.test/dashboard/settings/billing',
    })
    const body2 = new URLSearchParams(String(fetchFn.mock.calls[1]?.[1]?.body))
    expect(body2.get('customer')).toBe('cus_123')
    expect(body2.get('customer_email')).toBeNull()
  })

  it('creates a billing portal session and rejects blank customerId or API failures', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ url: 'https://billing.stripe.com/p/session/bps_1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'No such customer' } }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
      )

    const adapter = makeAdapter(fetchFn)

    const portal = await adapter.createPortalSession({
      customerId: 'cus_123',
      returnUrl: 'https://app.hex.test/dashboard/settings/billing',
    })
    expect(portal).toEqual({ portalUrl: 'https://billing.stripe.com/p/session/bps_1' })
    expect(fetchFn.mock.calls[0]?.[0]).toBe('https://api.stripe.com/v1/billing_portal/sessions')

    await expect(
      adapter.createPortalSession({
        customerId: '   ',
        returnUrl: 'https://app.hex.test/dashboard/settings/billing',
      }),
    ).rejects.toThrow(PaymentProviderError)

    await expect(
      adapter.createPortalSession({
        customerId: 'cus_missing',
        returnUrl: 'https://app.hex.test/dashboard/settings/billing',
      }),
    ).rejects.toThrow('No such customer')
  })

  it('verifies and maps subscription checkout, lifecycle, payment failure, and ignored events', () => {
    const adapter = makeAdapter()
    const sign = (payload: string) => computeStripeSignatureHeader(payload, SECRET, NOW_SEC)

    const checkoutSub = JSON.stringify({
      id: 'evt_sub_checkout',
      type: 'checkout.session.completed',
      created: NOW_SEC,
      data: {
        object: {
          id: 'cs_sub_1',
          mode: 'subscription',
          payment_status: 'paid',
          customer: 'cus_1',
          subscription: 'sub_1',
          client_reference_id: 'org_ref',
          metadata: { organizationId: 'org_1' },
        },
      },
    })
    expect(adapter.verifyWebhookEvent(checkoutSub, sign(checkoutSub))).toEqual({
      eventId: 'evt_sub_checkout',
      type: 'checkout.session.completed',
      eventCreatedAt: new Date(NOW_SEC * 1000),
      organizationId: 'org_1',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: 'active',
    })

    // One-time invoice checkout sessions must be ignored by the billing webhook.
    const oneTimeCheckout = JSON.stringify({
      id: 'evt_onetime',
      type: 'checkout.session.completed',
      created: NOW_SEC,
      data: { object: { id: 'cs_inv', mode: 'payment', payment_status: 'paid' } },
    })
    expect(adapter.verifyWebhookEvent(oneTimeCheckout, sign(oneTimeCheckout)).type).toBe('ignored')

    // Nested items.data[0].current_period_end (newer Stripe API versions).
    const subUpdated = JSON.stringify({
      id: 'evt_sub_upd',
      type: 'customer.subscription.updated',
      created: NOW_SEC,
      data: {
        object: {
          id: 'sub_1',
          customer: 'cus_1',
          status: 'active',
          metadata: { organizationId: 'org_1' },
          items: { data: [{ current_period_end: PERIOD_END_SEC }] },
        },
      },
    })
    expect(adapter.verifyWebhookEvent(subUpdated, sign(subUpdated))).toEqual({
      eventId: 'evt_sub_upd',
      type: 'customer.subscription.updated',
      eventCreatedAt: new Date(NOW_SEC * 1000),
      organizationId: 'org_1',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: 'active',
      currentPeriodEnd: new Date(PERIOD_END_SEC * 1000),
    })

    const subDeleted = JSON.stringify({
      id: 'evt_sub_del',
      type: 'customer.subscription.deleted',
      created: NOW_SEC,
      data: {
        object: {
          id: 'sub_1',
          customer: 'cus_1',
          status: 'active',
          current_period_end: PERIOD_END_SEC,
          metadata: { organizationId: 'org_1' },
        },
      },
    })
    expect(adapter.verifyWebhookEvent(subDeleted, sign(subDeleted))).toMatchObject({
      type: 'customer.subscription.deleted',
      status: 'canceled',
      currentPeriodEnd: new Date(PERIOD_END_SEC * 1000),
    })

    const invFailed = JSON.stringify({
      id: 'evt_inv_fail',
      type: 'invoice.payment_failed',
      created: NOW_SEC,
      data: {
        object: {
          customer: 'cus_1',
          parent: {
            subscription_details: {
              subscription: 'sub_1',
              metadata: { organizationId: 'org_1' },
            },
          },
        },
      },
    })
    expect(adapter.verifyWebhookEvent(invFailed, sign(invFailed))).toEqual({
      eventId: 'evt_inv_fail',
      type: 'invoice.payment_failed',
      eventCreatedAt: new Date(NOW_SEC * 1000),
      organizationId: 'org_1',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: 'past_due',
    })
  })

  it('rejects tampered signatures, stale timestamps, and payloads missing event.created', () => {
    const adapter = makeAdapter()
    const payload = JSON.stringify({
      id: 'evt_bad',
      type: 'customer.subscription.updated',
      created: NOW_SEC,
      data: { object: { id: 'sub_1', status: 'active' } },
    })
    const validSig = computeStripeSignatureHeader(payload, SECRET, NOW_SEC)
    const staleSig = computeStripeSignatureHeader(payload, SECRET, NOW_SEC - 301)

    expect(() => adapter.verifyWebhookEvent(`${payload} `, validSig)).toThrow(
      PaymentWebhookSignatureError,
    )
    expect(() => adapter.verifyWebhookEvent(payload, staleSig)).toThrow(
      PaymentWebhookSignatureError,
    )

    const missingCreated = JSON.stringify({
      id: 'evt_nocreated',
      type: 'customer.subscription.updated',
      data: { object: { id: 'sub_1', status: 'active' } },
    })
    expect(() =>
      adapter.verifyWebhookEvent(
        missingCreated,
        computeStripeSignatureHeader(missingCreated, SECRET, NOW_SEC),
      ),
    ).toThrow(PaymentWebhookSignatureError)
  })
})
