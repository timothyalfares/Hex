import { describe, expect, it } from 'vitest'
import {
  canIssueChangeOrderReceipt,
  canIssueMilestoneReceipt,
  formatApprovalReceiptRef,
  formatReceiptDaysDelta,
  formatReceiptSignedAmount,
  formatReceiptTimestampUtc,
  parseApprovalReceiptKind,
} from '../approval-receipt'

describe('approval-receipt helpers (Spec 015)', () => {
  it('parses valid receipt kinds and rejects unknown strings', () => {
    expect(parseApprovalReceiptKind('milestone')).toBe('milestone')
    expect(parseApprovalReceiptKind('change-order')).toBe('change-order')
    expect(parseApprovalReceiptKind('invoice')).toBeNull()
    expect(parseApprovalReceiptKind('')).toBeNull()
  })

  it('builds deterministic MS-/CO- receipt reference codes', () => {
    expect(formatApprovalReceiptRef('milestone', 'a1b2c3d4-1111-4111-8111-111111111111')).toBe(
      'MS-A1B2C3D4',
    )
    expect(formatApprovalReceiptRef('change-order', 'e5f6a7b8-2222-4222-8222-222222222222')).toBe(
      'CO-E5F6A7B8',
    )
  })

  it('enforces finalized decision status and signer presence', () => {
    const at = '2026-12-25T10:30:00.000Z'
    expect(canIssueMilestoneReceipt('signed_off', at, 'Jordan Client')).toBe(true)
    expect(canIssueMilestoneReceipt('ready_for_review', at, 'Jordan Client')).toBe(false)
    expect(canIssueMilestoneReceipt('signed_off', null, 'Jordan Client')).toBe(false)
    expect(canIssueMilestoneReceipt('signed_off', at, '   ')).toBe(false)

    expect(canIssueChangeOrderReceipt('approved', at, 'Jordan Client')).toBe(true)
    expect(canIssueChangeOrderReceipt('declined', at, 'Jordan Client')).toBe(true)
    expect(canIssueChangeOrderReceipt('sent', at, 'Jordan Client')).toBe(false)
    expect(canIssueChangeOrderReceipt('draft', at, 'Jordan Client')).toBe(false)
    expect(canIssueChangeOrderReceipt('approved', at, null)).toBe(false)
  })

  it('formats UTC timestamps, signed deltas, and days cleanly', () => {
    expect(formatReceiptTimestampUtc('2026-12-25T14:07:00.000Z')).toBe('25 Dec 2026 · 14:07 UTC')
    expect(formatReceiptTimestampUtc('invalid')).toBe('—')
    expect(formatReceiptSignedAmount(420_000, 'USD')).toBe('+$4,200.00')
    expect(formatReceiptSignedAmount(-50_000, 'USD')).toBe('-$500.00')
    expect(formatReceiptSignedAmount(0, 'USD')).toBe('$0.00')
    expect(formatReceiptDaysDelta(0)).toBe('No schedule change')
    expect(formatReceiptDaysDelta(1)).toBe('+1 day')
    expect(formatReceiptDaysDelta(-3)).toBe('-3 days')
  })
})
