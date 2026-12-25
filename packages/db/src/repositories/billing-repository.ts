import {
  type BillingState,
  type PlanTier,
  type SubscriptionStatus,
  shouldApplySubscriptionUpdate,
} from '@hex/core/billing'
import type { VerifiedBillingWebhookEvent } from '@hex/core/ports'
import { and, count, eq, isNull, notInArray } from 'drizzle-orm'
import type { Database } from '../client'
import { auditLog, billingWebhookEvent, invitation, project, workspaceSettings } from '../schema'

export interface BillingRecord extends BillingState {
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
  currentPeriodEnd: Date | null
  subscriptionUpdatedAt: Date | null
}

export interface BillingUsageCounts {
  activeProjectCount: number
  pendingInviteCount: number
}

export interface ApplySubscriptionWebhookInput {
  eventId: string
  eventType: Exclude<VerifiedBillingWebhookEvent['type'], 'ignored'>
  eventCreatedAt: Date
  organizationId?: string
  customerId?: string
  subscriptionId?: string
  status?: SubscriptionStatus
  currentPeriodEnd?: Date | null
}

export interface ApplySubscriptionWebhookResult {
  applied: boolean
  reason?: 'not_found' | 'stale' | 'no_status' | 'duplicate' | 'customer_mismatch'
  organizationId?: string
}

export interface BillingRepository {
  getBillingState(organizationId: string): Promise<BillingRecord>
  getUsageCounts(organizationId: string): Promise<BillingUsageCounts>
  saveCustomerId(organizationId: string, customerId: string): Promise<void>
  applySubscriptionWebhook(
    input: ApplySubscriptionWebhookInput,
  ): Promise<ApplySubscriptionWebhookResult>
}

const FAIL_CLOSED_BILLING_RECORD: BillingRecord = {
  plan: 'trial',
  subscriptionStatus: 'trialing',
  trialEndsAt: null,
  stripeCustomerId: null,
  stripeSubscriptionId: null,
  currentPeriodEnd: null,
  subscriptionUpdatedAt: null,
}

function mapBillingRow(row: typeof workspaceSettings.$inferSelect): BillingRecord {
  return {
    plan: row.plan as PlanTier,
    subscriptionStatus: row.subscriptionStatus as SubscriptionStatus,
    trialEndsAt: row.trialEndsAt,
    stripeCustomerId: row.stripeCustomerId,
    stripeSubscriptionId: row.stripeSubscriptionId,
    currentPeriodEnd: row.subscriptionCurrentPeriodEnd,
    subscriptionUpdatedAt: row.subscriptionUpdatedAt,
  }
}

export class DrizzleBillingRepository implements BillingRepository {
  constructor(private readonly db: Database) {}

  async getBillingState(organizationId: string): Promise<BillingRecord> {
    const [row] = await this.db
      .select()
      .from(workspaceSettings)
      .where(eq(workspaceSettings.organizationId, organizationId))
      .limit(1)
    return row ? mapBillingRow(row) : { ...FAIL_CLOSED_BILLING_RECORD }
  }

  async getUsageCounts(organizationId: string): Promise<BillingUsageCounts> {
    const [[projectRow], [inviteRow]] = await Promise.all([
      this.db
        .select({ total: count() })
        .from(project)
        .where(
          and(
            eq(project.organizationId, organizationId),
            notInArray(project.status, ['completed', 'archived']),
          ),
        ),
      this.db
        .select({ total: count() })
        .from(invitation)
        .where(
          and(eq(invitation.organizationId, organizationId), eq(invitation.status, 'pending')),
        ),
    ])

    return {
      activeProjectCount: Number(projectRow?.total ?? 0),
      pendingInviteCount: Number(inviteRow?.total ?? 0),
    }
  }

  async saveCustomerId(organizationId: string, customerId: string): Promise<void> {
    const trimmed = customerId.trim()
    if (!trimmed) return
    await this.db
      .update(workspaceSettings)
      .set({
        stripeCustomerId: trimmed,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(workspaceSettings.organizationId, organizationId),
          isNull(workspaceSettings.stripeCustomerId),
        ),
      )
  }

  async applySubscriptionWebhook(
    input: ApplySubscriptionWebhookInput,
  ): Promise<ApplySubscriptionWebhookResult> {
    if (!input.status) {
      return { applied: false, reason: 'no_status' }
    }
    const nextStatus = input.status

    return this.db.transaction(async (tx) => {
      let existing: typeof workspaceSettings.$inferSelect | undefined

      if (input.organizationId) {
        const rows = await tx
          .select()
          .from(workspaceSettings)
          .where(eq(workspaceSettings.organizationId, input.organizationId))
          .for('update')
          .limit(1)
        existing = rows[0]
      } else if (input.subscriptionId) {
        const rows = await tx
          .select()
          .from(workspaceSettings)
          .where(eq(workspaceSettings.stripeSubscriptionId, input.subscriptionId))
          .for('update')
          .limit(1)
        existing = rows[0]
      } else if (input.customerId) {
        const rows = await tx
          .select()
          .from(workspaceSettings)
          .where(eq(workspaceSettings.stripeCustomerId, input.customerId))
          .for('update')
          .limit(1)
        existing = rows[0]
      }

      if (!existing) {
        return { applied: false, reason: 'not_found' }
      }

      // Never allow an unrelated Stripe customer to overwrite an already-linked workspace.
      if (
        existing.stripeCustomerId &&
        input.customerId &&
        existing.stripeCustomerId !== input.customerId
      ) {
        return {
          applied: false,
          reason: 'customer_mismatch',
          organizationId: existing.organizationId,
        }
      }

      if (!shouldApplySubscriptionUpdate(existing.subscriptionUpdatedAt, input.eventCreatedAt)) {
        return { applied: false, reason: 'stale', organizationId: existing.organizationId }
      }

      const nextPlan: PlanTier =
        nextStatus === 'active' || nextStatus === 'past_due' ? 'studio' : existing.plan
      const nextCustomerId = existing.stripeCustomerId ?? input.customerId ?? null
      const nextSubscriptionId = input.subscriptionId ?? existing.stripeSubscriptionId ?? null
      const nextPeriodEnd =
        input.currentPeriodEnd !== undefined
          ? input.currentPeriodEnd
          : existing.subscriptionCurrentPeriodEnd

      const unchanged =
        existing.plan === nextPlan &&
        existing.subscriptionStatus === nextStatus &&
        existing.stripeCustomerId === nextCustomerId &&
        existing.stripeSubscriptionId === nextSubscriptionId &&
        (existing.subscriptionCurrentPeriodEnd?.getTime() ?? null) ===
          (nextPeriodEnd?.getTime() ?? null) &&
        (existing.subscriptionUpdatedAt?.getTime() ?? null) === input.eventCreatedAt.getTime()

      if (unchanged) {
        return { applied: false, reason: 'duplicate', organizationId: existing.organizationId }
      }

      // Persist eventId atomically before mutating so replays and same-second
      // duplicates are blocked even after subsequent subscription updates.
      const [recordedEvent] = await tx
        .insert(billingWebhookEvent)
        .values({
          organizationId: existing.organizationId,
          eventId: input.eventId,
          eventType: input.eventType,
          eventCreatedAt: input.eventCreatedAt,
        })
        .onConflictDoNothing({ target: billingWebhookEvent.eventId })
        .returning({ id: billingWebhookEvent.id })

      if (!recordedEvent) {
        return { applied: false, reason: 'duplicate', organizationId: existing.organizationId }
      }

      await tx
        .update(workspaceSettings)
        .set({
          plan: nextPlan,
          subscriptionStatus: nextStatus,
          stripeCustomerId: nextCustomerId,
          stripeSubscriptionId: nextSubscriptionId,
          subscriptionCurrentPeriodEnd: nextPeriodEnd,
          subscriptionUpdatedAt: input.eventCreatedAt,
          updatedAt: new Date(),
        })
        .where(eq(workspaceSettings.organizationId, existing.organizationId))

      // Non-PII audit metadata only.
      await tx.insert(auditLog).values({
        organizationId: existing.organizationId,
        actorId: null,
        actorType: 'system',
        action: 'billing.subscription_updated',
        entityType: 'workspace_settings',
        entityId: existing.id,
        metadata: {
          plan: nextPlan,
          status: nextStatus,
          previousStatus: existing.subscriptionStatus,
          eventId: input.eventId,
          eventType: input.eventType,
        },
      })

      return { applied: true, organizationId: existing.organizationId }
    })
  }
}
