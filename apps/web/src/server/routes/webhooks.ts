import { buildPaymentReceiptEmail } from '@hex/core/emails'
import type { EmailPort, PaymentPort } from '@hex/core/ports'
import { UuidParamSchema } from '@hex/core/schemas'
import type { InvoiceRepository, PortalRepository } from '@hex/db'
import { getAppBaseUrl, runNotificationBestEffort } from '../services'
import { type ApiHono, errorResponse, readBoundedBodyText } from './helpers'

export const WEBHOOK_MAX_BODY_BYTES = 256 * 1024

export function registerWebhookRoutes(
  app: ApiHono,
  portalRepo: () => PortalRepository,
  paymentPort: () => PaymentPort | null,
  invoiceRepo?: () => InvoiceRepository,
  emailPort?: () => EmailPort,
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

    if (result.settled && !result.duplicate && invoiceRepo && emailPort) {
      const organizationId = event.organizationId
      const invoiceId = event.invoiceId
      const amountMinor = event.amountMinor
      const currency = event.currency
      await runNotificationBestEffort('invoice.paid.stripe', async () => {
        const invRepo = invoiceRepo()
        if (typeof invRepo.findDetailById !== 'function') return
        const detail = await invRepo.findDetailById(organizationId, invoiceId)
        if (!detail?.client.email || !detail.project?.portalToken) return
        const pRepo = portalRepo()
        const portal =
          typeof pRepo.getByToken === 'function'
            ? await pRepo.getByToken(detail.project.portalToken)
            : null
        const template = buildPaymentReceiptEmail({
          workspaceName: portal?.workspace.name ?? 'Hex',
          projectTitle: detail.project.title,
          invoiceNumber: detail.invoice.invoiceNumber,
          amountMinor,
          currency,
          portalUrl: `${getAppBaseUrl()}/p/${encodeURIComponent(detail.project.portalToken)}`,
        })
        await emailPort().sendEmail({ to: detail.client.email, ...template })
      })
    }

    return c.json({ received: true, settled: result.settled, duplicate: result.duplicate })
  })
}
