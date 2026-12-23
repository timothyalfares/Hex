import { z } from 'zod'
import {
  type CurrencyCode,
  CurrencyMismatchError,
  InvalidMoneyAmountError,
  addMoney,
  assertMinorUnits,
  calculateTaxMinor,
  money,
} from './money'
import { InvoiceStatusSchema } from './states'
import {
  INT4_MAX,
  OptionalNullableCalendarDateSchema,
  optionalNullableText,
  queryInt,
} from './validation'

export const LEDGER_ACCOUNT_CODES = [
  'accounts_receivable',
  'cash',
  'revenue',
  'tax_payable',
] as const
export type LedgerAccountCode = (typeof LEDGER_ACCOUNT_CODES)[number]

export const LEDGER_ENTRY_TYPES = ['debit', 'credit'] as const
export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number]

export const INVOICE_ITEM_SOURCE_TYPES = ['milestone', 'change_order', 'custom'] as const
export type InvoiceItemSourceType = (typeof INVOICE_ITEM_SOURCE_TYPES)[number]

export class NegativeInvoiceTotalError extends Error {
  constructor(subtotalMinor: number, currency: CurrencyCode) {
    super(
      `Invoice subtotal cannot be negative (${subtotalMinor} ${currency}). Add offsetting milestones or add-ons before invoicing.`,
    )
    this.name = 'NegativeInvoiceTotalError'
  }
}

export class UnbalancedJournalError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnbalancedJournalError'
  }
}

/**
 * Formats a sequential invoice number (e.g. `INV` + `1` -> `INV-0001`).
 * Avoids double hyphens if `prefix` already ends with `-`.
 */
export function formatInvoiceNumber(prefix: string, seq: number): string {
  const normalizedPrefix = prefix.trim().toUpperCase()
  if (!Number.isInteger(seq) || seq < 1) {
    throw new RangeError(`Invoice sequence must be a positive integer, received ${seq}.`)
  }
  const sep = normalizedPrefix.endsWith('-') ? '' : '-'
  return `${normalizedPrefix}${sep}${String(seq).padStart(4, '0')}`
}

function hasUniqueIds(ids: readonly string[]): boolean {
  return new Set(ids).size === ids.length
}

export const CreateProjectInvoiceSchema = z
  .object({
    milestoneIds: z
      .array(z.string().uuid('Invalid milestone ID format.'))
      .max(100, 'Cannot bill more than 100 milestones on one invoice.')
      .default([])
      .refine(hasUniqueIds, 'Duplicate milestone IDs are not allowed.'),
    changeOrderIds: z
      .array(z.string().uuid('Invalid change order ID format.'))
      .max(100, 'Cannot bill more than 100 change orders on one invoice.')
      .default([])
      .refine(hasUniqueIds, 'Duplicate change order IDs are not allowed.'),
    dueDate: OptionalNullableCalendarDateSchema,
    taxRateBps: z
      .number()
      .int('Tax rate must be an integer in basis points.')
      .min(0, 'Tax rate cannot be negative.')
      .max(10_000, 'Tax rate cannot exceed 100% (10000 bps).')
      .optional(),
    notes: optionalNullableText(2000, 'Invoice notes'),
  })
  .strict()
  .refine((data) => data.milestoneIds.length > 0 || data.changeOrderIds.length > 0, {
    message: 'Select at least one signed-off milestone or approved change order.',
  })

export type CreateProjectInvoiceInput = z.infer<typeof CreateProjectInvoiceSchema>

export const MarkInvoicePaidSchema = z
  .object({
    reference: optionalNullableText(120, 'Payment reference'),
  })
  .strict()

export type MarkInvoicePaidInput = z.infer<typeof MarkInvoicePaidSchema>

export const InvoiceQuerySchema = z.object({
  status: InvoiceStatusSchema.optional(),
  projectId: z.string().uuid('Invalid project ID format.').optional(),
  limit: queryInt(50, 1, 100),
  offset: queryInt(0, 0, 100_000),
})

export type InvoiceQuery = z.infer<typeof InvoiceQuerySchema>

export interface InvoiceLineTotalInput {
  lineTotalMinor: number
  currency: CurrencyCode
}

export interface InvoiceTotals {
  subtotalMinor: number
  taxRateBps: number
  taxMinor: number
  totalMinor: number
  currency: CurrencyCode
}

/**
 * Computes invoice subtotal, tax, and total in integer minor units.
 * Supports negative scope-credit line items while enforcing a `$0` invoice floor.
 */
export function buildInvoiceTotals(
  items: readonly InvoiceLineTotalInput[],
  taxRateBps: number,
  currency: CurrencyCode,
): InvoiceTotals {
  assertMinorUnits(taxRateBps, 'taxRateBps')
  if (taxRateBps < 0 || taxRateBps > 10_000) {
    throw new RangeError(`taxRateBps must be between 0 and 10000, received ${taxRateBps}.`)
  }

  let subtotal = money(0, currency)
  for (const item of items) {
    subtotal = addMoney(subtotal, money(item.lineTotalMinor, item.currency))
  }

  if (subtotal.amountMinor < 0) {
    throw new NegativeInvoiceTotalError(subtotal.amountMinor, currency)
  }
  if (subtotal.amountMinor > INT4_MAX) {
    throw new InvalidMoneyAmountError(subtotal.amountMinor, 'subtotalMinor')
  }

  const taxMinor = calculateTaxMinor(subtotal.amountMinor, taxRateBps)
  const totalMinor = subtotal.amountMinor + taxMinor
  assertMinorUnits(totalMinor, 'totalMinor')
  if (totalMinor > INT4_MAX) {
    throw new InvalidMoneyAmountError(totalMinor, 'totalMinor')
  }

  return {
    subtotalMinor: subtotal.amountMinor,
    taxRateBps,
    taxMinor,
    totalMinor,
    currency,
  }
}

export interface JournalPostingLine {
  journalGroupId: string
  accountCode: LedgerAccountCode
  entryType: LedgerEntryType
  amountMinor: number
  currency: CurrencyCode
  referenceType: 'invoice' | 'payment' | 'change_order'
  referenceId: string
  description: string
}

/**
 * Verifies double-entry balance (`SUM(debit) === SUM(credit)`) using BigInt,
 * single currency, and strictly positive integer amounts.
 */
export function assertBalancedJournal(entries: readonly JournalPostingLine[]): void {
  if (entries.length === 0) return

  const currency = entries[0]?.currency as CurrencyCode
  let debits = 0n
  let credits = 0n

  for (const entry of entries) {
    if (entry.currency !== currency) {
      throw new CurrencyMismatchError(currency, entry.currency)
    }
    assertMinorUnits(entry.amountMinor, 'ledgerEntry.amountMinor')
    if (entry.amountMinor <= 0) {
      throw new UnbalancedJournalError('Ledger entry amount must be strictly positive.')
    }
    const amt = BigInt(entry.amountMinor)
    if (entry.entryType === 'debit') {
      debits += amt
    } else {
      credits += amt
    }
  }

  if (debits !== credits) {
    throw new UnbalancedJournalError(
      `Journal entries are unbalanced: debits=${debits.toString()} credits=${credits.toString()} ${currency}.`,
    )
  }
}

export interface IssuedInvoiceJournalInput {
  invoiceId: string
  invoiceNumber: string
  subtotalMinor: number
  taxMinor: number
  totalMinor: number
  currency: CurrencyCode
}

export function buildIssuedJournalEntries(
  invoice: IssuedInvoiceJournalInput,
  journalGroupId: string,
): JournalPostingLine[] {
  assertMinorUnits(invoice.subtotalMinor, 'subtotalMinor')
  assertMinorUnits(invoice.taxMinor, 'taxMinor')
  assertMinorUnits(invoice.totalMinor, 'totalMinor')

  if (invoice.totalMinor === 0) {
    return []
  }

  const entries: JournalPostingLine[] = [
    {
      journalGroupId,
      accountCode: 'accounts_receivable',
      entryType: 'debit',
      amountMinor: invoice.totalMinor,
      currency: invoice.currency,
      referenceType: 'invoice',
      referenceId: invoice.invoiceId,
      description: `Invoice ${invoice.invoiceNumber} issued`,
    },
  ]

  if (invoice.subtotalMinor > 0) {
    entries.push({
      journalGroupId,
      accountCode: 'revenue',
      entryType: 'credit',
      amountMinor: invoice.subtotalMinor,
      currency: invoice.currency,
      referenceType: 'invoice',
      referenceId: invoice.invoiceId,
      description: `Revenue for invoice ${invoice.invoiceNumber}`,
    })
  }

  if (invoice.taxMinor > 0) {
    entries.push({
      journalGroupId,
      accountCode: 'tax_payable',
      entryType: 'credit',
      amountMinor: invoice.taxMinor,
      currency: invoice.currency,
      referenceType: 'invoice',
      referenceId: invoice.invoiceId,
      description: `Tax payable for invoice ${invoice.invoiceNumber}`,
    })
  }

  assertBalancedJournal(entries)
  return entries
}

export function buildVoidReversalEntries(
  originalEntries: readonly JournalPostingLine[],
  reversalGroupId: string,
  invoiceNumber: string,
): JournalPostingLine[] {
  if (originalEntries.length === 0) {
    return []
  }

  const reversed: JournalPostingLine[] = originalEntries.map((entry) => ({
    ...entry,
    journalGroupId: reversalGroupId,
    entryType: entry.entryType === 'debit' ? 'credit' : 'debit',
    description: `Void reversal (${invoiceNumber}): ${entry.description}`,
  }))

  assertBalancedJournal(reversed)
  return reversed
}

export interface PaymentJournalInput {
  paymentId: string
  invoiceNumber: string
  amountMinor: number
  currency: CurrencyCode
}

export function buildPaymentJournalEntries(
  payment: PaymentJournalInput,
  journalGroupId: string,
): JournalPostingLine[] {
  assertMinorUnits(payment.amountMinor, 'payment.amountMinor')
  if (payment.amountMinor <= 0) {
    return []
  }

  const entries: JournalPostingLine[] = [
    {
      journalGroupId,
      accountCode: 'cash',
      entryType: 'debit',
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      referenceType: 'payment',
      referenceId: payment.paymentId,
      description: `Payment received for invoice ${payment.invoiceNumber}`,
    },
    {
      journalGroupId,
      accountCode: 'accounts_receivable',
      entryType: 'credit',
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      referenceType: 'payment',
      referenceId: payment.paymentId,
      description: `Accounts receivable settled for invoice ${payment.invoiceNumber}`,
    },
  ]

  assertBalancedJournal(entries)
  return entries
}

const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/

function needsCsvFormulaNeutralization(str: string): boolean {
  if (CSV_FORMULA_PREFIX_RE.test(str)) {
    return true
  }
  let idx = 0
  while (idx < str.length) {
    const code = str.charCodeAt(idx)
    if (
      code === 0x20 ||
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      code === 0x0b ||
      code === 0x0c
    ) {
      idx++
      continue
    }
    return code === 0x3d || code === 0x2b || code === 0x2d || code === 0x40
  }
  return false
}

/**
 * RFC 4180 CSV cell escaping with formula-injection neutralization
 * (prefixes cells starting with `=`, `+`, `-`, `@`, `\t`, `\r`, or whitespace + formula chars with `'`).
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return ''
  }
  const str = String(value)
  const neutralized =
    typeof value === 'string' && needsCsvFormulaNeutralization(str) ? `'${str}` : str
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`
  }
  return neutralized
}
