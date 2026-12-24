import { createHmac, timingSafeEqual } from 'node:crypto'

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

export const DEFAULT_STRIPE_API_BASE_URL = 'https://api.stripe.com'
export const DEFAULT_TOLERANCE_SECONDS = 300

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

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export interface VerifiedStripeEnvelope {
  eventId: string
  eventType: string
  eventCreated: number | undefined
  dataObj: Record<string, unknown>
}

export function verifyStripeWebhookEnvelope(
  rawBody: string,
  signatureHeader: string,
  options: {
    webhookSecret: string
    toleranceSeconds: number
    nowMs: () => number
  },
): VerifiedStripeEnvelope {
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
  const nowSec = Math.floor(options.nowMs() / 1000)
  if (Math.abs(nowSec - timestampSec) > options.toleranceSeconds) {
    throw new PaymentWebhookSignatureError('Stripe webhook timestamp outside tolerance window.')
  }

  const expectedSig = createHmac('sha256', options.webhookSecret)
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

  const eventCreated =
    typeof event?.created === 'number' && Number.isFinite(event.created) && event.created > 0
      ? event.created
      : undefined

  return { eventId, eventType, eventCreated, dataObj }
}
