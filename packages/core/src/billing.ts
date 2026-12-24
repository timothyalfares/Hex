import { z } from 'zod'

export const PLAN_TIER = ['trial', 'studio'] as const
export type PlanTier = (typeof PLAN_TIER)[number]

export const SUBSCRIPTION_STATUS = ['none', 'trialing', 'active', 'past_due', 'canceled'] as const
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUS)[number]

export const TRIAL_DAYS = 14
export const STUDIO_CURRENCY = 'USD' as const
export const STUDIO_MONTHLY_PRICE_MINOR = 4900

export const BILLING_ACTION_RATE_LIMIT = {
  limit: 10,
  windowSeconds: 3600,
} as const

export interface PlanLimits {
  /** `null` means unlimited. */
  maxActiveProjects: number | null
  /** `null` means unlimited. */
  maxPendingInvites: number | null
  maxOutboundEmailsPerDay: number
  /** `null` means unlimited. */
  maxOutboundEmailsPerTrial: number | null
  maxOutboundEmailsPerRecipientPerHour: number
}

export const TRIAL_LIMITS: PlanLimits = {
  maxActiveProjects: 5,
  maxPendingInvites: 5,
  maxOutboundEmailsPerDay: 20,
  maxOutboundEmailsPerTrial: 100,
  maxOutboundEmailsPerRecipientPerHour: 3,
}

export const STUDIO_LIMITS: PlanLimits = {
  maxActiveProjects: null,
  maxPendingInvites: null,
  maxOutboundEmailsPerDay: 200,
  maxOutboundEmailsPerTrial: null,
  maxOutboundEmailsPerRecipientPerHour: 10,
}

export interface BillingState {
  plan: PlanTier
  subscriptionStatus: SubscriptionStatus
  trialEndsAt: Date | null
}

export const PlanLimitsSchema = z
  .object({
    maxActiveProjects: z.number().int().nonnegative().nullable(),
    maxPendingInvites: z.number().int().nonnegative().nullable(),
    maxOutboundEmailsPerDay: z.number().int().positive(),
    maxOutboundEmailsPerTrial: z.number().int().positive().nullable(),
    maxOutboundEmailsPerRecipientPerHour: z.number().int().positive(),
  })
  .strict()

export const BillingSummarySchema = z
  .object({
    plan: z.enum(PLAN_TIER),
    subscriptionStatus: z.enum(SUBSCRIPTION_STATUS),
    trialEndsAt: z.string().datetime().nullable(),
    currentPeriodEnd: z.string().datetime().nullable(),
    activeProjectCount: z.number().int().nonnegative(),
    limits: PlanLimitsSchema,
    billingEnabled: z.boolean(),
  })
  .strict()
export type BillingSummary = z.infer<typeof BillingSummarySchema>

const MS_PER_DAY = 24 * 60 * 60 * 1000

/** Computes the UTC end timestamp for a new trial starting at `startedAt`. */
export function computeTrialEndsAt(startedAt: Date, trialDays: number = TRIAL_DAYS): Date {
  const end = new Date(startedAt.getTime())
  end.setUTCDate(end.getUTCDate() + trialDays)
  return end
}

/** True only when the workspace holds an active paid Studio subscription. */
export function isStudioActive(state: Pick<BillingState, 'plan' | 'subscriptionStatus'>): boolean {
  return state.plan === 'studio' && state.subscriptionStatus === 'active'
}

/** Returns the effective quota limits for the workspace's current subscription state. */
export function getPlanLimits(
  state: Pick<BillingState, 'plan' | 'subscriptionStatus'>,
): PlanLimits {
  return isStudioActive(state) ? STUDIO_LIMITS : TRIAL_LIMITS
}

/**
 * True when the workspace is in a writable state:
 * - active paid Studio subscription, or
 * - `trialing` with a non-null `trialEndsAt` strictly in the future.
 *
 * `none`, `past_due`, `canceled`, and expired/missing-end trials fail closed to read-only.
 */
export function canWriteWorkspace(state: BillingState, now: Date): boolean {
  if (isStudioActive(state)) return true
  if (state.subscriptionStatus === 'trialing' && state.trialEndsAt !== null) {
    return now.getTime() < state.trialEndsAt.getTime()
  }
  return false
}

/** True when a trial workspace has passed its `trialEndsAt` without an active Studio plan. */
export function isTrialExpired(state: BillingState, now: Date): boolean {
  if (isStudioActive(state)) return false
  if (state.subscriptionStatus === 'trialing') {
    return state.trialEndsAt !== null && now.getTime() >= state.trialEndsAt.getTime()
  }
  return state.plan === 'trial'
}

/** Whole remaining trial days (ceiling), `0` when expired, or `null` when not trialing. */
export function getTrialDaysRemaining(state: BillingState, now: Date): number | null {
  if (isStudioActive(state)) return null
  if (state.subscriptionStatus !== 'trialing' || state.trialEndsAt === null) return null
  const remainingMs = state.trialEndsAt.getTime() - now.getTime()
  return remainingMs <= 0 ? 0 : Math.ceil(remainingMs / MS_PER_DAY)
}

/** Checks both write access and the active-project quota for creating a new project. */
export function canCreateProject(
  state: BillingState,
  activeProjectCount: number,
  now: Date,
): boolean {
  if (!canWriteWorkspace(state, now)) return false
  const limit = getPlanLimits(state).maxActiveProjects
  if (limit === null) return true
  return activeProjectCount < limit
}

/** Checks both write access and the pending-invitation quota for sending a new invite. */
export function canCreateInvite(
  state: BillingState,
  pendingInviteCount: number,
  now: Date,
): boolean {
  if (!canWriteWorkspace(state, now)) return false
  const limit = getPlanLimits(state).maxPendingInvites
  if (limit === null) return true
  return pendingInviteCount < limit
}

/** Guards against applying out-of-order subscription webhooks older than the stored timestamp. */
export function shouldApplySubscriptionUpdate(
  currentUpdatedAt: Date | null,
  eventCreatedAt: Date,
): boolean {
  if (currentUpdatedAt === null) return true
  return eventCreatedAt.getTime() >= currentUpdatedAt.getTime()
}
