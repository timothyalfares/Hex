import type { PaymentPort } from '@hex/core/ports'
import { UuidParamSchema } from '@hex/core/schemas'
import type { PortalRepository } from '@hex/db'
import { type ApiHono, errorResponse, readBoundedBodyText } from './helpers'

export const WEBHOOK_MAX_BODY_BYTES = 256 * 1024

export function registerWebhookRoutes(
  app: ApiHono,
  portalRepo: () => PortalRepository,
  paymentPort: () => PaymentPort | null,
) {
  app.post('/webhooks/stripe', async (c) => {
    const payments = paymentPort()
    if (!payments) {
      return errorResponse(
        c,
        503,
        'PAYMENT_UNAVAILABLE',
        'Stripe webhook handling is not currently configured.',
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
    const event = payments.verifyWebhookEvent(readResult.text, signature)

    if (event.type !== 'checkout.session.completed') {
      return c.json({ received: true, ignored: true })
    }

    if (
      !event.organizationId ||
      !event.invoiceId ||
      !UuidParamSchema.safeParse(event.invoiceId).success ||
      event.amountMinor === undefined ||
      !event.currency
    ) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        'Stripe webhook payload is missing valid invoice metadata.',
      )
    }

    const result = await portalRepo().settleStripeWebhookPayment({
      eventId: event.eventId,
      organizationId: event.organizationId,
      invoiceId: event.invoiceId,
      amountMinor: event.amountMinor,
      currency: event.currency,
      providerRef: event.paymentIntentId ?? event.sessionId ?? null,
    })

    return c.json({ received: true, settled: result.settled, duplicate: result.duplicate })
  })
}
