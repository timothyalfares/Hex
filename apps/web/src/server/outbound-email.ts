import { createHash } from 'node:crypto'
import { type PlanLimits, TRIAL_DAYS, TRIAL_LIMITS } from '@hex/core/billing'
import type { EmailPort, RateLimitPort, SendEmailInput } from '@hex/core/ports'
import { checkRateLimitSafe, runNotificationBestEffort } from './services'

export const OUTBOUND_EMAIL_DAY_WINDOW_SECONDS = 86_400
export const OUTBOUND_EMAIL_HOUR_WINDOW_SECONDS = 3_600
export const OUTBOUND_EMAIL_TRIAL_WINDOW_SECONDS = TRIAL_DAYS * OUTBOUND_EMAIL_DAY_WINDOW_SECONDS

export type OutboundEmailBlockReason =
  | 'email_not_verified'
  | 'recipient_limit'
  | 'daily_limit'
  | 'trial_limit'

export type OutboundEmailQuotaResult =
  | { allowed: true }
  | {
      allowed: false
      reason: Exclude<OutboundEmailBlockReason, 'email_not_verified'>
      resetAtMs: number
    }

/**
 * Hashes a normalized recipient email so rate-limit keys in Redis/memory never store PII.
 */
export function hashRecipientEmail(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32)
}

/**
 * Enforces outbound email anti-abuse ceilings via `RateLimitPort`:
 * - per-recipient hourly cap (`email:to:<hash>:<orgId>`)
 * - per-org daily cap (`email:org:<orgId>:day`)
 * - optional per-org trial cap (`email:org:<orgId>:trial`) when `maxOutboundEmailsPerTrial !== null`
 *
 * Checks recipient first so retries against a single blocked recipient do not drain org quota.
 */
export async function checkOutboundEmailQuota(
  limiter: RateLimitPort,
  params: {
    organizationId: string
    recipientEmail: string
    limits?: PlanLimits
  },
): Promise<OutboundEmailQuotaResult> {
  const limits = params.limits ?? TRIAL_LIMITS
  const recipientHash = hashRecipientEmail(params.recipientEmail)

  const recipientCheck = await checkRateLimitSafe(
    limiter,
    `email:to:${recipientHash}:${params.organizationId}`,
    limits.maxOutboundEmailsPerRecipientPerHour,
    OUTBOUND_EMAIL_HOUR_WINDOW_SECONDS,
  )
  if (!recipientCheck.allowed) {
    console.warn('[hex:email:quota_blocked]', { reason: 'recipient_limit' })
    return { allowed: false, reason: 'recipient_limit', resetAtMs: recipientCheck.resetAtMs }
  }

  const dailyCheck = await checkRateLimitSafe(
    limiter,
    `email:org:${params.organizationId}:day`,
    limits.maxOutboundEmailsPerDay,
    OUTBOUND_EMAIL_DAY_WINDOW_SECONDS,
  )
  if (!dailyCheck.allowed) {
    console.warn('[hex:email:quota_blocked]', { reason: 'daily_limit' })
    return { allowed: false, reason: 'daily_limit', resetAtMs: dailyCheck.resetAtMs }
  }

  if (limits.maxOutboundEmailsPerTrial !== null) {
    const trialCheck = await checkRateLimitSafe(
      limiter,
      `email:org:${params.organizationId}:trial`,
      limits.maxOutboundEmailsPerTrial,
      OUTBOUND_EMAIL_TRIAL_WINDOW_SECONDS,
    )
    if (!trialCheck.allowed) {
      console.warn('[hex:email:quota_blocked]', { reason: 'trial_limit' })
      return { allowed: false, reason: 'trial_limit', resetAtMs: trialCheck.resetAtMs }
    }
  }

  return { allowed: true }
}

export async function sendOutboundEmailWithGuard(params: {
  emailVerified: boolean
  organizationId: string
  recipientEmail: string
  emailPort: EmailPort
  rateLimitPort: RateLimitPort
  eventName: string
  limits?: PlanLimits
  send: (emailPort: EmailPort) => Promise<void>
}): Promise<{ sent: true } | { sent: false; reason: OutboundEmailBlockReason }> {
  if (!params.emailVerified) {
    return { sent: false, reason: 'email_not_verified' }
  }

  const quota = await checkOutboundEmailQuota(params.rateLimitPort, {
    organizationId: params.organizationId,
    recipientEmail: params.recipientEmail,
    limits: params.limits,
  })
  if (!quota.allowed) {
    return { sent: false, reason: quota.reason }
  }

  await runNotificationBestEffort(params.eventName, () => params.send(params.emailPort))
  return { sent: true }
}

export async function sendDirectOutboundEmailWithGuard(params: {
  emailVerified: boolean
  organizationId: string
  input: SendEmailInput & { to: string }
  emailPort: EmailPort
  rateLimitPort: RateLimitPort
  eventName: string
  limits?: PlanLimits
}): Promise<{ sent: true } | { sent: false; reason: OutboundEmailBlockReason }> {
  return sendOutboundEmailWithGuard({
    emailVerified: params.emailVerified,
    organizationId: params.organizationId,
    recipientEmail: params.input.to,
    emailPort: params.emailPort,
    rateLimitPort: params.rateLimitPort,
    eventName: params.eventName,
    limits: params.limits,
    send: async (port) => {
      await port.sendEmail(params.input)
    },
  })
}
