import { describe, expect, it } from 'vitest'
import { buildInvoiceCsv } from '../repositories/invoice-repository'

describe('buildInvoiceCsv', () => {
  it('renders headers only for empty results', () => {
    expect(buildInvoiceCsv([])).toBe(
      'invoice_number,status,client_name,project_title,currency,subtotal,tax_rate,tax,total,due_date,issued_at,paid_at,created_at',
    )
  })

  it('formats minor units without floats and neutralizes CSV formula injection', () => {
    const csv = buildInvoiceCsv([
      {
        invoiceNumber: 'INV-0001',
        status: 'paid',
        clientName: '=HYPERLINK("https://evil.test")',
        projectTitle: 'Acme, "Phase 1"',
        currency: 'AUD',
        subtotalMinor: 125_005,
        taxRateBps: 1000,
        taxMinor: 12_501,
        totalMinor: 137_506,
        dueDate: new Date('2026-04-30T00:00:00.000Z'),
        issuedAt: new Date('2026-04-01T12:00:00.000Z'),
        paidAt: null,
        createdAt: new Date('2026-04-01T10:00:00.000Z'),
      },
    ])

    const lines = csv.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toBe(
      `INV-0001,paid,"'=HYPERLINK(""https://evil.test"")","Acme, ""Phase 1""",AUD,1250.05,10.00%,125.01,1375.06,2026-04-30,2026-04-01,,2026-04-01`,
    )
  })
})
