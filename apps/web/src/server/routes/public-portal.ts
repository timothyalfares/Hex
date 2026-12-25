import { canAcceptOnlinePayments, computeApplicationFeeMinor } from '@hex/core/billing'
import {
  PublicApproveChangeOrderSchema,
  PublicDeclineChangeOrderSchema,
} from '@hex/core/change-orders'
import { buildClientActionNotificationEmail } from '@hex/core/emails'
import type { EmailPort, PaymentPort } from '@hex/core/ports'
import {
  PORTAL_TOKEN_REGEX,
  PublicRequestChangesSchema,
  PublicSignOffSchema,
} from '@hex/core/projects'
import type { BillingRepository, PortalRepository } from '@hex/db'
import type { Context } from 'hono'
import { z } from 'zod'
import { getAppBaseUrl, runNotificationBestEffort } from '../services'
import {
  type ApiHono,
  JSON_CONTENT_TYPE_RE,
  errorResponse,
  parseUuidParam,
  readBoundedBodyText,
  zodFieldErrors,
} from './helpers'

export const PORTAL_SECURITY_HEADERS = [
  ['Referrer-Policy', 'no-referrer'],
  ['Cache-Control', 'no-store'],
  ['X-Robots-Tag', 'noindex, nofollow, noarchive'],
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
  ['Content-Security-Policy', "object-src 'none'; base-uri 'self'; frame-ancestors 'none'"],
] as const

export const PORTAL_MAX_BODY_BYTES = 16 * 1024

export function applyPortalSecurityHeaders(c: Context): void {
  for (const [name, value] of PORTAL_SECURITY_HEADERS) {
    c.header(name, value)
  }
}

type ParsedPortalMutation<T> =
  | { ok: true; token: string; entityId: string; data: T }
  | { ok: false; response: Response }

/**
 * Enforces the strict Spec 002 §5 guard order for unauthenticated portal POST mutations:
 * 1. Sec-Fetch-Site / Origin strict allowlist (403)
 * 2. Content-Type: application/json (400)
 * 3. Bounded body size <= 16 KB (413 / 400)
 * 4. Portal token format (404)
 * 5. Entity UUID format (400)
 * 6. JSON parse + strict Zod schema (400)
 */
async function parsePortalMutationRequest<T>(
  c: Context,
  trustedOrigins: string[],
  paramName: string,
  paramLabel: string,
  schema: z.ZodType<T>,
  fallbackMessage: string,
): Promise<ParsedPortalMutation<T>> {
  const secFetchSite = c.req.header('sec-fetch-site')?.trim().toLowerCase()
  const originHeader = c.req.header('origin')?.trim()
  if (
    secFetchSite === 'cross-site' ||
    !originHeader ||
    originHeader === 'null' ||
    !trustedOrigins.includes(originHeader)
  ) {
    return {
      ok: false,
      response: errorResponse(
        c,
        403,
        'CSRF_FORBIDDEN',
        'Cross-origin portal requests are not allowed.',
      ),
    }
  }

  const contentType = c.req.header('content-type') ?? ''
  if (!JSON_CONTENT_TYPE_RE.test(contentType)) {
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', 'Content-Type must be application/json.'),
    }
  }

  const readResult = await readBoundedBodyText(c, PORTAL_MAX_BODY_BYTES)
  if (!readResult.ok) {
    if (readResult.reason === 'too_large') {
      return {
        ok: false,
        response: errorResponse(c, 413, 'VALIDATION_ERROR', 'Request body is too large.'),
      }
    }
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', 'Failed to read request body.'),
    }
  }

  const token = c.req.param('token') ?? ''
  if (!PORTAL_TOKEN_REGEX.test(token)) {
    return {
      ok: false,
      response: errorResponse(c, 404, 'NOT_FOUND', 'Client portal link not found.'),
    }
  }

  const parsedEntityId = parseUuidParam(c, paramName, paramLabel)
  if (!parsedEntityId.ok) {
    return { ok: false, response: parsedEntityId.response }
  }

  let rawData: unknown
  try {
    rawData = JSON.parse(readResult.text)
  } catch {
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.'),
    }
  }

  const parsed = schema.safeParse(rawData)
  if (!parsed.success) {
    return {
      ok: false,
      response: errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? fallbackMessage,
        zodFieldErrors(parsed.error),
      ),
    }
  }

  return { ok: true, token, entityId: parsedEntityId.id, data: parsed.data }
}

const EmptyCheckoutBodySchema = z.object({}).strict()

async function notifyAgencyClientAction(
  portalRepo: () => PortalRepository,
  emailPort: (() => EmailPort) | undefined,
  token: string,
  eventName: string,
  actionLabel: string,
  itemTitle: string,
): Promise<void> {
  if (!emailPort) return
  await runNotificationBestEffort(eventName, async () => {
    const repo = portalRepo()
    if (typeof repo.getNotificationTarget !== 'function') return
    const target = await repo.getNotificationTarget(token)
    if (!target?.recipientEmail) return
    const template = buildClientActionNotificationEmail({
      workspaceName: target.workspaceName,
      projectTitle: target.projectTitle,
      actionLabel,
      itemTitle,
      dashboardUrl: `${getAppBaseUrl()}/dashboard/projects/${target.projectId}`,
    })
    await emailPort().sendEmail({ to: target.recipientEmail, ...template })
  })
}

function readConnectFeeBps(): number {
  const raw = process.env.STRIPE_CONNECT_APPLICATION_FEE_BPS?.trim()
  if (!raw) return 0
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed >= 10_000) {
    return 0
  }
  return parsed
}

export function registerPublicPortalRoutes(
  app: ApiHono,
  portalRepo: () => PortalRepository,
  trustedOrigins: string[],
  paymentPort: () => PaymentPort | null = () => null,
  emailPort?: () => EmailPort,
  billingRepo?: () => BillingRepository,
) {
  app.get('/public/portal/:token', async (c) => {
    const token = c.req.param('token')
    if (!PORTAL_TOKEN_REGEX.test(token)) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Client portal link not found.')
    }

    const portal = await portalRepo().getByToken(token)
    if (!portal) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Client portal link not found.')
    }

    return c.json(portal)
  })

  app.get('/public/portal/:token/invoices/:invoiceId', async (c) => {
    const token = c.req.param('token')
    if (!PORTAL_TOKEN_REGEX.test(token)) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Client portal link not found.')
    }
    const invoiceId = parseUuidParam(c, 'invoiceId', 'invoice')
    if (!invoiceId.ok) {
      return invoiceId.response
    }

    const detail = await portalRepo().getInvoiceDetail(token, invoiceId.id)
    return c.json(detail)
  })

  app.post('/public/portal/:token/milestones/:milestoneId/sign-off', async (c) => {
    const parsed = await parsePortalMutationRequest(
      c,
      trustedOrigins,
      'milestoneId',
      'milestone',
      PublicSignOffSchema,
      'Invalid sign-off details.',
    )
    if (!parsed.ok) {
      return parsed.response
    }

    const milestone = await portalRepo().signOffMilestone(
      parsed.token,
      parsed.entityId,
      parsed.data,
    )
    await notifyAgencyClientAction(
      portalRepo,
      emailPort,
      parsed.token,
      'milestone.signed_off',
      'Milestone signed off',
      milestone.title,
    )
    return c.json({ milestone })
  })

  app.post('/public/portal/:token/milestones/:milestoneId/request-changes', async (c) => {
    const parsed = await parsePortalMutationRequest(
      c,
      trustedOrigins,
      'milestoneId',
      'milestone',
      PublicRequestChangesSchema,
      'Invalid change request details.',
    )
    if (!parsed.ok) {
      return parsed.response
    }

    const milestone = await portalRepo().requestMilestoneChanges(
      parsed.token,
      parsed.entityId,
      parsed.data,
    )
    await notifyAgencyClientAction(
      portalRepo,
      emailPort,
      parsed.token,
      'milestone.changes_requested',
      'Revision requested',
      milestone.title,
    )
    return c.json({ milestone })
  })

  app.post('/public/portal/:token/change-orders/:changeOrderId/approve', async (c) => {
    const parsed = await parsePortalMutationRequest(
      c,
      trustedOrigins,
      'changeOrderId',
      'change order',
      PublicApproveChangeOrderSchema,
      'Invalid change order approval details.',
    )
    if (!parsed.ok) {
      return parsed.response
    }

    const changeOrder = await portalRepo().approveChangeOrder(
      parsed.token,
      parsed.entityId,
      parsed.data,
    )
    await notifyAgencyClientAction(
      portalRepo,
      emailPort,
      parsed.token,
      'change_order.approved',
      'Change order approved',
      changeOrder.title,
    )
    return c.json({ changeOrder })
  })

  app.post('/public/portal/:token/change-orders/:changeOrderId/decline', async (c) => {
    const parsed = await parsePortalMutationRequest(
      c,
      trustedOrigins,
      'changeOrderId',
      'change order',
      PublicDeclineChangeOrderSchema,
      'Invalid change order decline details.',
    )
    if (!parsed.ok) {
      return parsed.response
    }

    const changeOrder = await portalRepo().declineChangeOrder(
      parsed.token,
      parsed.entityId,
      parsed.data,
    )
    await notifyAgencyClientAction(
      portalRepo,
      emailPort,
      parsed.token,
      'change_order.declined',
      'Change order declined',
      changeOrder.title,
    )
    return c.json({ changeOrder })
  })

  app.post('/public/portal/:token/invoices/:invoiceId/checkout', async (c) => {
    const parsed = await parsePortalMutationRequest(
      c,
      trustedOrigins,
      'invoiceId',
      'invoice',
      EmptyCheckoutBodySchema,
      'Invalid checkout request.',
    )
    if (!parsed.ok) {
      return parsed.response
    }

    const payments = paymentPort()
    if (!payments) {
      return errorResponse(
        c,
        503,
        'PAYMENT_UNAVAILABLE',
        'Online payments are not currently configured.',
      )
    }

    const target = await portalRepo().getCheckoutTarget(parsed.token, parsed.entityId)
    const getConnectState = billingRepo?.().getConnectState
    if (!getConnectState) {
      return errorResponse(
        c,
        503,
        'PAYMENTS_NOT_ENABLED',
        'Online payments are not enabled for this studio.',
      )
    }
    const connect = await getConnectState.call(billingRepo?.(), target.organizationId)
    if (!canAcceptOnlinePayments(connect, true)) {
      return errorResponse(
        c,
        503,
        'PAYMENTS_NOT_ENABLED',
        'Online payments are not enabled for this studio yet.',
      )
    }

    const applicationFeeMinor = computeApplicationFeeMinor(target.amountMinor, readConnectFeeBps())
    const rawOrigin = c.req.header('origin')?.trim() ?? ''
    const canonicalOrigin = trustedOrigins.includes(rawOrigin) ? rawOrigin : getAppBaseUrl()
    const basePortalUrl = `${canonicalOrigin}/p/${encodeURIComponent(parsed.token)}`
    const bucket = Math.floor(Date.now() / 300_000)

    const session = await payments.createCheckoutSession({
      organizationId: target.organizationId,
      invoiceId: target.invoiceId,
      invoiceNumber: target.invoiceNumber,
      amountMinor: target.amountMinor,
      currency: target.currency,
      customerEmail: target.customerEmail,
      successUrl: `${basePortalUrl}?payment=success`,
      cancelUrl: `${basePortalUrl}?payment=cancelled`,
      idempotencyKey: `checkout:${target.invoiceId}:${target.amountMinor}:${bucket}`,
      destinationAccountId: connect.accountId ?? undefined,
      applicationFeeMinor,
    })

    return c.json({ checkoutUrl: session.checkoutUrl })
  })
}
