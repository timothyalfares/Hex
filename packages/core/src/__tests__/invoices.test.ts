import { describe, expect, it } from 'vitest'
import {
  CreateProjectInvoiceSchema,
  type JournalPostingLine,
  NegativeInvoiceTotalError,
  UnbalancedJournalError,
  assertBalancedJournal,
  buildInvoiceTotals,
  buildIssuedJournalEntries,
  buildPaymentJournalEntries,
  buildVoidReversalEntries,
  escapeCsvCell,
  formatInvoiceNumber,
} from '../invoices'
import { CurrencyMismatchError } from '../money'

const ID_1 = '11111111-1111-4111-8111-111111111111'
const ID_2 = '22222222-2222-4222-8222-222222222222'
const GROUP_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const GROUP_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('@hex/core/invoices', () => {
  it('formats sequential invoice numbers cleanly', () => {
    expect(formatInvoiceNumber('inv', 1)).toBe('INV-0001')
    expect(formatInvoiceNumber('HEX-', 42)).toBe('HEX-0042')
    expect(formatInvoiceNumber('INV', 12345)).toBe('INV-12345')
    expect(() => formatInvoiceNumber('INV', 0)).toThrow(RangeError)
  })

  it('validates CreateProjectInvoiceSchema strictly', () => {
    const valid = CreateProjectInvoiceSchema.safeParse({
      milestoneIds: [ID_1],
      changeOrderIds: [ID_2],
      dueDate: '2026-04-30',
      taxRateBps: 1000,
      notes: '  Net 14 days  ',
    })
    expect(valid.success).toBe(true)
    if (valid.success) {
      expect(valid.data.notes).toBe('Net 14 days')
      expect(valid.data.dueDate?.toISOString()).toBe('2026-04-30T00:00:00.000Z')
    }

    expect(
      CreateProjectInvoiceSchema.safeParse({ milestoneIds: [], changeOrderIds: [] }).success,
    ).toBe(false)
    expect(CreateProjectInvoiceSchema.safeParse({ milestoneIds: [ID_1, ID_1] }).success).toBe(false)
    expect(
      CreateProjectInvoiceSchema.safeParse({ milestoneIds: [ID_1], taxRateBps: 10_001 }).success,
    ).toBe(false)
    expect(
      CreateProjectInvoiceSchema.safeParse({ milestoneIds: [ID_1], extra: true }).success,
    ).toBe(false)
  })

  it('computes invoice totals with credits, tax, negative floor, and currency parity', () => {
    const withTax = buildInvoiceTotals(
      [
        { lineTotalMinor: 150_000, currency: 'AUD' },
        { lineTotalMinor: -25_000, currency: 'AUD' },
      ],
      1000,
      'AUD',
    )
    expect(withTax).toEqual({
      subtotalMinor: 125_000,
      taxRateBps: 1000,
      taxMinor: 12_500,
      totalMinor: 137_500,
      currency: 'AUD',
    })

    const zero = buildInvoiceTotals(
      [
        { lineTotalMinor: 50_000, currency: 'USD' },
        { lineTotalMinor: -50_000, currency: 'USD' },
      ],
      1000,
      'USD',
    )
    expect(zero).toEqual({
      subtotalMinor: 0,
      taxRateBps: 1000,
      taxMinor: 0,
      totalMinor: 0,
      currency: 'USD',
    })

    expect(() => buildInvoiceTotals([{ lineTotalMinor: -100, currency: 'AUD' }], 0, 'AUD')).toThrow(
      NegativeInvoiceTotalError,
    )

    expect(() =>
      buildInvoiceTotals(
        [
          { lineTotalMinor: 1000, currency: 'AUD' },
          { lineTotalMinor: 500, currency: 'USD' },
        ],
        0,
        'AUD',
      ),
    ).toThrow(CurrencyMismatchError)
  })

  it('builds balanced double-entry journals for issue, void reversal, and payment', () => {
    expect(
      buildIssuedJournalEntries(
        {
          invoiceId: ID_1,
          invoiceNumber: 'INV-0001',
          subtotalMinor: 0,
          taxMinor: 0,
          totalMinor: 0,
          currency: 'AUD',
        },
        GROUP_1,
      ),
    ).toEqual([])

    const noTax = buildIssuedJournalEntries(
      {
        invoiceId: ID_1,
        invoiceNumber: 'INV-0002',
        subtotalMinor: 100_000,
        taxMinor: 0,
        totalMinor: 100_000,
        currency: 'AUD',
      },
      GROUP_1,
    )
    expect(noTax).toHaveLength(2)
    expect(noTax.map((e) => [e.accountCode, e.entryType, e.amountMinor])).toEqual([
      ['accounts_receivable', 'debit', 100_000],
      ['revenue', 'credit', 100_000],
    ])

    const withTax = buildIssuedJournalEntries(
      {
        invoiceId: ID_1,
        invoiceNumber: 'INV-0003',
        subtotalMinor: 100_000,
        taxMinor: 10_000,
        totalMinor: 110_000,
        currency: 'AUD',
      },
      GROUP_1,
    )
    expect(withTax).toHaveLength(3)
    expect(withTax.map((e) => [e.accountCode, e.entryType, e.amountMinor])).toEqual([
      ['accounts_receivable', 'debit', 110_000],
      ['revenue', 'credit', 100_000],
      ['tax_payable', 'credit', 10_000],
    ])

    const reversal = buildVoidReversalEntries(withTax, GROUP_2, 'INV-0003')
    expect(reversal).toHaveLength(3)
    expect(reversal[0]?.journalGroupId).toBe(GROUP_2)
    expect(reversal.map((e) => [e.accountCode, e.entryType, e.amountMinor])).toEqual([
      ['accounts_receivable', 'credit', 110_000],
      ['revenue', 'debit', 100_000],
      ['tax_payable', 'debit', 10_000],
    ])

    const paid = buildPaymentJournalEntries(
      { paymentId: ID_2, invoiceNumber: 'INV-0003', amountMinor: 110_000, currency: 'AUD' },
      GROUP_2,
    )
    expect(paid.map((e) => [e.accountCode, e.entryType, e.amountMinor])).toEqual([
      ['cash', 'debit', 110_000],
      ['accounts_receivable', 'credit', 110_000],
    ])
  })

  it('rejects unbalanced, non-positive, and mixed-currency journals', () => {
    const base: JournalPostingLine = {
      journalGroupId: GROUP_1,
      accountCode: 'cash',
      entryType: 'debit',
      amountMinor: 100,
      currency: 'AUD',
      referenceType: 'payment',
      referenceId: ID_1,
      description: 'Test',
    }

    expect(() => assertBalancedJournal([base])).toThrow(UnbalancedJournalError)
    expect(() =>
      assertBalancedJournal([
        { ...base, amountMinor: 0 },
        { ...base, entryType: 'credit', amountMinor: 0 },
      ]),
    ).toThrow(UnbalancedJournalError)
    expect(() =>
      assertBalancedJournal([base, { ...base, entryType: 'credit', currency: 'USD' }]),
    ).toThrow(CurrencyMismatchError)
  })

  it('escapes CSV cells and neutralizes formula injection', () => {
    expect(escapeCsvCell(null)).toBe('')
    expect(escapeCsvCell(undefined)).toBe('')
    expect(escapeCsvCell(-250)).toBe('-250')
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)")
    expect(escapeCsvCell('+cmd|calc')).toBe("'+cmd|calc")
    expect(escapeCsvCell('-1+1')).toBe("'-1+1")
    expect(escapeCsvCell('@IMPORTXML()')).toBe("'@IMPORTXML()")
    expect(escapeCsvCell(' =SUM(1,1)')).toBe('"\' =SUM(1,1)"')
    expect(escapeCsvCell('\n=1+1')).toBe('"\'\n=1+1"')
    expect(escapeCsvCell('\tfoo')).toBe("'\tfoo")
    expect(escapeCsvCell('\rfoo')).toBe('"\'\rfoo"')
    expect(escapeCsvCell('Acme, "Pty" Ltd')).toBe('"Acme, ""Pty"" Ltd"')
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"')
  })
})
