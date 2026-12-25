import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import type { ChangeOrderStatus, MilestoneStatus } from '@hex/core/states'

export type ApprovalReceiptKind = 'milestone' | 'change-order'

export function parseApprovalReceiptKind(raw: string): ApprovalReceiptKind | null {
  if (raw === 'milestone') return 'milestone'
  if (raw === 'change-order') return 'change-order'
  return null
}

/**
 * Deterministic short receipt code derived from the item UUID prefix (`MS-A1B2C3D4` / `CO-E5F6A7B8`).
 */
export function formatApprovalReceiptRef(kind: ApprovalReceiptKind, itemId: string): string {
  const prefix = kind === 'milestone' ? 'MS' : 'CO'
  const clean = itemId.replaceAll('-', '').slice(0, 8).toUpperCase()
  return `${prefix}-${clean}`
}

export function canIssueMilestoneReceipt(
  status: MilestoneStatus,
  signedOffAt: Date | string | null,
  signedOffBy: string | null,
): boolean {
  return status === 'signed_off' && Boolean(signedOffAt) && Boolean(signedOffBy?.trim())
}

export function canIssueChangeOrderReceipt(
  status: ChangeOrderStatus,
  actedAt: Date | string | null,
  actedBy: string | null,
): boolean {
  return (
    (status === 'approved' || status === 'declined') && Boolean(actedAt) && Boolean(actedBy?.trim())
  )
}

export function formatReceiptTimestampUtc(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const datePart = date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const timePart = date.toISOString().slice(11, 16)
  return `${datePart} · ${timePart} UTC`
}

export function formatReceiptSignedAmount(amountMinor: number, currency: CurrencyCode): string {
  if (amountMinor === 0) return formatMoney(money(0, currency))
  const abs = formatMoney(money(Math.abs(amountMinor), currency))
  return amountMinor > 0 ? `+${abs}` : `-${abs}`
}

export function formatReceiptDaysDelta(daysDelta: number): string {
  if (daysDelta === 0) return 'No schedule change'
  const sign = daysDelta > 0 ? '+' : '-'
  const abs = Math.abs(daysDelta)
  return `${sign}${abs} ${abs === 1 ? 'day' : 'days'}`
}
