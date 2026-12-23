import { describe, expect, it } from 'vitest'
import {
  BusinessProfileSchema,
  buildIssuerSnapshot,
  canClientPayInvoice,
  computeDueDate,
  isClientVisibleInvoiceStatus,
} from '../business-profile'

describe('computeDueDate', () => {
  it('adds terms in UTC days', () => {
    const issued = new Date('2026-01-31T10:00:00Z')
    expect(computeDueDate(issued, 0).toISOString()).toBe('2026-01-31T10:00:00.000Z')
    expect(computeDueDate(issued, 14).toISOString()).toBe('2026-02-14T10:00:00.000Z')
    expect(computeDueDate(issued, 30).toISOString()).toBe('2026-03-02T10:00:00.000Z')
  })
  it('does not mutate input', () => {
    const issued = new Date('2026-03-01T00:00:00Z')
    computeDueDate(issued, 5)
    expect(issued.toISOString()).toBe('2026-03-01T00:00:00.000Z')
  })
})

describe('BusinessProfileSchema', () => {
  it('applies defaults and blanks to null', () => {
    const r = BusinessProfileSchema.parse({ legalName: '  ', taxId: ' 123 ' })
    expect(r.legalName).toBeNull()
    expect(r.taxId).toBe('123')
    expect(r.taxIdLabel).toBe('ABN')
    expect(r.paymentTermsDays).toBe(14)
  })
  it('enforces bounds', () => {
    expect(BusinessProfileSchema.safeParse({ paymentTermsDays: 366 }).success).toBe(false)
    expect(BusinessProfileSchema.safeParse({ paymentTermsDays: -1 }).success).toBe(false)
    expect(BusinessProfileSchema.safeParse({ bankDetails: 'x'.repeat(501) }).success).toBe(false)
  })
})

describe('buildIssuerSnapshot', () => {
  it('builds address lines and defaults', () => {
    const s = buildIssuerSnapshot({
      legalName: ' Acme Pty ',
      addressLine1: '1 Main St',
      city: 'Sydney',
      region: 'NSW',
      postalCode: '2000',
      country: 'Australia',
    })
    expect(s.legalName).toBe('Acme Pty')
    expect(s.addressLines).toEqual(['1 Main St', 'Sydney NSW 2000', 'Australia'])
    expect(s.taxIdLabel).toBe('ABN')
    expect(s.paymentTermsDays).toBe(14)
  })
  it('handles empty profile', () => {
    const s = buildIssuerSnapshot({})
    expect(s.addressLines).toEqual([])
    expect(s.legalName).toBeNull()
  })
})

describe('client invoice visibility', () => {
  it('hides draft and void', () => {
    expect(isClientVisibleInvoiceStatus('draft')).toBe(false)
    expect(isClientVisibleInvoiceStatus('void')).toBe(false)
    expect(isClientVisibleInvoiceStatus('sent')).toBe(true)
    expect(isClientVisibleInvoiceStatus('paid')).toBe(true)
  })
  it('only allows payment on open statuses', () => {
    expect(canClientPayInvoice('sent')).toBe(true)
    expect(canClientPayInvoice('paid')).toBe(false)
  })
})
