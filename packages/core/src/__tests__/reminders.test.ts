import { describe, expect, it } from 'vitest'
import {
  buildChangeOrderReminderEmail,
  buildInvoiceReminderEmail,
  buildMilestoneReminderEmail,
} from '../emails'
import {
  REMINDER_AUDIT_ACTION,
  REMINDER_COOLDOWN_MS,
  SendReminderSchema,
  buildReminderLockKey,
  canRemindChangeOrder,
  canRemindInvoice,
  canRemindMilestone,
  getReminderCooldownState,
  isInvoiceOverdueAt,
} from '../reminders'

describe('@hex/core/reminders', () => {
  it('validates SendReminderSchema strictly and trims optional note', () => {
    expect(SendReminderSchema.parse({})).toEqual({})
    expect(SendReminderSchema.parse({ note: '   ' })).toEqual({ note: null })
    expect(SendReminderSchema.parse({ note: null })).toEqual({ note: null })
    expect(SendReminderSchema.parse({ note: '  Quick bump before Friday  ' })).toEqual({
      note: 'Quick bump before Friday',
    })

    expect(SendReminderSchema.safeParse({ note: 'a'.repeat(501) }).success).toBe(false)
    expect(SendReminderSchema.safeParse({ note: 'ok', extraField: true }).success).toBe(false)
  })

  it('computes 24h cooldown eligibility boundaries accurately', () => {
    const now = new Date('2026-12-25T12:00:00Z')

    expect(getReminderCooldownState(null, now)).toEqual({
      eligible: true,
      lastRemindedAt: null,
      nextEligibleAt: null,
      retryAfterSeconds: 0,
    })

    // 23h 59m 30s ago -> blocked with 30s retry
    const almostDone = new Date(now.getTime() - REMINDER_COOLDOWN_MS + 30_000)
    const blocked = getReminderCooldownState(almostDone, now)
    expect(blocked.eligible).toBe(false)
    expect(blocked.lastRemindedAt).toEqual(almostDone)
    expect(blocked.nextEligibleAt).toEqual(new Date(almostDone.getTime() + REMINDER_COOLDOWN_MS))
    expect(blocked.retryAfterSeconds).toBe(30)

    // Sub-second remaining rounds up to at least 1s
    const tinyRemaining = new Date(now.getTime() - REMINDER_COOLDOWN_MS + 100)
    expect(getReminderCooldownState(tinyRemaining, now).retryAfterSeconds).toBe(1)

    // Exactly 24h ago -> eligible
    const exactBoundary = new Date(now.getTime() - REMINDER_COOLDOWN_MS)
    expect(getReminderCooldownState(exactBoundary, now)).toEqual({
      eligible: true,
      lastRemindedAt: exactBoundary,
      nextEligibleAt: null,
      retryAfterSeconds: 0,
    })

    // Older than 24h -> eligible
    const older = new Date(now.getTime() - REMINDER_COOLDOWN_MS - 60_000)
    expect(getReminderCooldownState(older, now).eligible).toBe(true)
  })

  it('enforces entity status eligibility and read-time overdue checks', () => {
    expect(canRemindMilestone('active', 'ready_for_review')).toBe(true)
    expect(canRemindMilestone('active', 'pending')).toBe(false)
    expect(canRemindMilestone('active', 'in_progress')).toBe(false)
    expect(canRemindMilestone('active', 'signed_off')).toBe(false)
    expect(canRemindMilestone('completed', 'ready_for_review')).toBe(false)
    expect(canRemindMilestone('archived', 'ready_for_review')).toBe(false)

    expect(canRemindChangeOrder('active', 'sent')).toBe(true)
    expect(canRemindChangeOrder('active', 'draft')).toBe(false)
    expect(canRemindChangeOrder('active', 'approved')).toBe(false)
    expect(canRemindChangeOrder('active', 'declined')).toBe(false)
    expect(canRemindChangeOrder('completed', 'sent')).toBe(false)
    expect(canRemindChangeOrder('archived', 'sent')).toBe(false)

    expect(canRemindInvoice('sent')).toBe(true)
    expect(canRemindInvoice('overdue')).toBe(true)
    expect(canRemindInvoice('draft')).toBe(false)
    expect(canRemindInvoice('paid')).toBe(false)
    expect(canRemindInvoice('void')).toBe(false)

    const now = new Date('2026-12-25T10:00:00Z')
    expect(isInvoiceOverdueAt('overdue', null, now)).toBe(true)
    expect(isInvoiceOverdueAt('sent', new Date('2026-12-24T00:00:00Z'), now)).toBe(true)
    expect(isInvoiceOverdueAt('sent', new Date('2026-12-25T00:00:00Z'), now)).toBe(false)
    expect(isInvoiceOverdueAt('sent', new Date('2026-12-26T00:00:00Z'), now)).toBe(false)
    expect(isInvoiceOverdueAt('sent', null, now)).toBe(false)
    expect(isInvoiceOverdueAt('paid', new Date('2026-01-01T00:00:00Z'), now)).toBe(false)

    expect(REMINDER_AUDIT_ACTION.milestone).toBe('milestone.reminder_sent')
    expect(REMINDER_AUDIT_ACTION.change_order).toBe('change_order.reminder_sent')
    expect(REMINDER_AUDIT_ACTION.invoice).toBe('invoice.reminder_sent')
    expect(buildReminderLockKey('org-1', 'invoice', 'inv-1')).toBe(
      'remind:lock:org-1:invoice:inv-1',
    )
  })

  it('builds escaped reminder emails and never interpolates note into subject', () => {
    const portalUrl = 'https://app.hex.test/p/token123'
    const injectedNote = 'Hi <img src=x onerror=alert(1)>\r\nBcc: evil@example.com'

    const milestone = buildMilestoneReminderEmail({
      workspaceName: 'Northstar',
      projectTitle: 'Redesign',
      milestoneTitle: 'Homepage UI',
      amountMinor: 250_000,
      currency: 'USD',
      note: injectedNote,
      portalUrl,
    })
    expect(milestone.subject).toBe('Reminder: Milestone awaiting review — Homepage UI (Redesign)')
    expect(milestone.subject).not.toContain('Bcc:')
    expect(milestone.subject).not.toContain('<img')
    expect(milestone.html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(milestone.html).toContain('<br />')
    expect(milestone.html).not.toContain('<img src=x')
    expect(milestone.text).toContain('Note from studio:')
    expect(milestone.text).toContain(portalUrl)

    const co = buildChangeOrderReminderEmail({
      workspaceName: 'Northstar',
      projectTitle: 'Redesign',
      changeOrderTitle: 'Add SSO',
      amountDeltaMinor: 150_000,
      daysDelta: 3,
      currency: 'USD',
      note: null,
      portalUrl,
    })
    expect(co.subject).toContain('Reminder: Change order awaiting approval')
    expect(co.html).not.toContain('Note from studio')
    expect(co.text).toContain('+3 days')

    const creditCo = buildChangeOrderReminderEmail({
      workspaceName: 'Northstar',
      projectTitle: 'Redesign',
      changeOrderTitle: 'Remove blog',
      amountDeltaMinor: -50_000,
      daysDelta: 0,
      currency: 'USD',
      portalUrl,
    })
    expect(creditCo.subject).toContain('Reminder: Scope credit awaiting approval')
    expect(creditCo.text).toContain('No schedule change')

    const invoiceDue = buildInvoiceReminderEmail({
      workspaceName: 'Northstar',
      projectTitle: 'Redesign',
      invoiceNumber: 'INV-0042',
      totalMinor: 500_000,
      currency: 'USD',
      dueDate: '2026-12-30',
      isOverdue: false,
      portalUrl,
    })
    expect(invoiceDue.subject).toBe('Reminder: Invoice INV-0042 from Northstar ($5,000.00)')
    expect(invoiceDue.html).toContain('Due 2026-12-30')

    const invoiceOverdue = buildInvoiceReminderEmail({
      workspaceName: 'Northstar',
      projectTitle: 'Redesign',
      invoiceNumber: 'INV-0042',
      totalMinor: 500_000,
      currency: 'USD',
      dueDate: '2026-12-10',
      isOverdue: true,
      note: 'Please settle this week',
      portalUrl,
    })
    expect(invoiceOverdue.subject).toBe(
      'Overdue reminder: Invoice INV-0042 from Northstar ($5,000.00)',
    )
    expect(invoiceOverdue.html).toContain('Overdue (was due 2026-12-10)')
    expect(invoiceOverdue.html).toContain('Please settle this week')
  })
})
