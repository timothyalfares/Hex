import { z } from 'zod'
import type { ChangeOrderStatus, InvoiceStatus, MilestoneStatus, ProjectStatus } from './states'
import { optionalNullableText } from './validation'

/** Minimum time between two reminder emails for the same milestone, change order, or invoice. */
export const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000

/** Short distributed lock window to prevent double-click duplicate sends before `audit_log` commits. */
export const REMINDER_LOCK_WINDOW_SECONDS = 60

export const ReminderEntityTypeSchema = z.enum(['milestone', 'change_order', 'invoice'])
export type ReminderEntityType = z.infer<typeof ReminderEntityTypeSchema>

export const REMINDER_AUDIT_ACTION: Record<ReminderEntityType, string> = {
  milestone: 'milestone.reminder_sent',
  change_order: 'change_order.reminder_sent',
  invoice: 'invoice.reminder_sent',
}

export const SendReminderSchema = z
  .object({
    note: optionalNullableText(500, 'Reminder note'),
  })
  .strict()

export type SendReminderInput = z.infer<typeof SendReminderSchema>

export interface ReminderCooldownState {
  eligible: boolean
  lastRemindedAt: Date | null
  nextEligibleAt: Date | null
  retryAfterSeconds: number
}

export function getReminderCooldownState(
  lastRemindedAt: Date | null,
  now: Date = new Date(),
  cooldownMs: number = REMINDER_COOLDOWN_MS,
): ReminderCooldownState {
  if (!lastRemindedAt) {
    return {
      eligible: true,
      lastRemindedAt: null,
      nextEligibleAt: null,
      retryAfterSeconds: 0,
    }
  }

  const nextEligibleMs = lastRemindedAt.getTime() + cooldownMs
  const remainingMs = nextEligibleMs - now.getTime()
  if (remainingMs <= 0) {
    return {
      eligible: true,
      lastRemindedAt,
      nextEligibleAt: null,
      retryAfterSeconds: 0,
    }
  }

  return {
    eligible: false,
    lastRemindedAt,
    nextEligibleAt: new Date(nextEligibleMs),
    retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
  }
}

function isProjectOpenForReminders(projectStatus: ProjectStatus): boolean {
  return projectStatus !== 'completed' && projectStatus !== 'archived'
}

export function canRemindMilestone(
  projectStatus: ProjectStatus,
  milestoneStatus: MilestoneStatus,
): boolean {
  return isProjectOpenForReminders(projectStatus) && milestoneStatus === 'ready_for_review'
}

export function canRemindChangeOrder(
  projectStatus: ProjectStatus,
  changeOrderStatus: ChangeOrderStatus,
): boolean {
  return isProjectOpenForReminders(projectStatus) && changeOrderStatus === 'sent'
}

export function canRemindInvoice(invoiceStatus: InvoiceStatus): boolean {
  return invoiceStatus === 'sent' || invoiceStatus === 'overdue'
}

/**
 * Matches read-time overdue checks across dashboard/portal views:
 * a `sent` invoice whose UTC calendar `dueDate` is strictly before today's UTC date is overdue.
 */
export function isInvoiceOverdueAt(
  status: InvoiceStatus,
  dueDate: Date | null,
  now: Date = new Date(),
): boolean {
  if (status === 'overdue') return true
  if (status !== 'sent' || !dueDate) return false
  const todayUtcIso = now.toISOString().slice(0, 10)
  const dueUtcIso = dueDate.toISOString().slice(0, 10)
  return dueUtcIso < todayUtcIso
}

export function buildReminderLockKey(
  organizationId: string,
  entityType: ReminderEntityType,
  entityId: string,
): string {
  return `remind:lock:${organizationId}:${entityType}:${entityId}`
}
