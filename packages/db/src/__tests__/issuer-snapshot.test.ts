import { type IssuerSnapshot, computeDueDate } from '@hex/core/business-profile'
import { describe, expect, it, vi } from 'vitest'
import type { Database } from '../client'
import { RepoError } from '../errors'
import { DrizzleInvoiceRepository } from '../repositories/invoice-repository'
import type { InvoiceRecord } from '../repositories/invoice-types'
import { DrizzlePortalRepository } from '../repositories/portal-repository'
import { auditLog, invoice, invoiceItem, ledgerEntry, project, workspaceSettings } from '../schema'

const VALID_TOKEN = 'a'.repeat(43)

function makeDraftInvoice(overrides?: Partial<InvoiceRecord>): InvoiceRecord {
  const now = new Date('2026-01-10T09:00:00Z')
  return {
    id: '11111111-1111-4111-8111-111111111111',
    organizationId: 'org-a',
    projectId: '22222222-2222-4222-8222-222222222222',
    clientId: '33333333-3333-4333-8333-333333333333',
    invoiceNumber: 'INV-0001',
    status: 'draft',
    currency: 'AUD',
    subtotalMinor: 100_000,
    taxRateBps: 1000,
    taxMinor: 10_000,
    totalMinor: 110_000,
    notes: null,
    dueDate: null,
    issuedAt: null,
    paidAt: null,
    voidedAt: null,
    pdfStorageKey: null,
    issuerSnapshot: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function makeSettingsRow(overrides?: Partial<typeof workspaceSettings.$inferSelect>) {
  const now = new Date('2026-01-01T00:00:00Z')
  return {
    id: '44444444-4444-4444-8444-444444444444',
    organizationId: 'org-a',
    defaultCurrency: 'AUD',
    brandColor: '#003441',
    invoicePrefix: 'INV',
    nextInvoiceSeq: 2,
    defaultTaxRateBps: 1000,
    legalName: 'Original Studio Pty Ltd',
    taxIdLabel: 'ABN',
    taxId: '12 345 678 901',
    addressLine1: '10 George St',
    addressLine2: null,
    city: 'Sydney',
    region: 'NSW',
    postalCode: '2000',
    country: 'Australia',
    bankDetails: 'BSB 062-000 / ACC 12345678',
    invoiceFooter: 'Thank you for your business.',
    paymentTermsDays: 30,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function createIssueMockDb(
  inv: InvoiceRecord,
  settings: ReturnType<typeof makeSettingsRow> | null,
) {
  let capturedUpdateSet: Record<string, unknown> | null = null
  const insertedTables: unknown[] = []

  const tx = {
    select: () => ({
      from: (table: unknown) => {
        const rows =
          table === invoice ? [inv] : table === workspaceSettings && settings ? [settings] : []
        const chain = {
          where: () => chain,
          for: () => chain,
          limit: async () => rows,
        }
        return chain
      },
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        capturedUpdateSet = values
        return {
          where: () => ({
            returning: async () => [{ ...inv, ...values }],
          }),
        }
      },
    }),
    insert: (table: unknown) => ({
      values: async () => {
        insertedTables.push(table)
      },
    }),
  }

  const db = {
    transaction: async <T>(fn: (arg: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as Database

  return {
    db,
    getUpdateSet: () => capturedUpdateSet,
    insertedTables,
  }
}

function createPortalDetailMockDb(params: {
  found: {
    projectId: string
    organizationId: string
    projectTitle: string
    projectStatus: string
    orgName: string
    clientName: string
    clientCompany: string | null
  } | null
  inv: InvoiceRecord | null
  items?: Array<{
    description: string
    quantity: number
    unitPriceMinor: number
    lineTotalMinor: number
  }>
  settings: ReturnType<typeof makeSettingsRow> | null
}) {
  const db = {
    select: () => ({
      from: (table: unknown) => {
        if (table === project) {
          const chain = {
            innerJoin: () => chain,
            where: () => chain,
            limit: async () => (params.found ? [params.found] : []),
          }
          return chain
        }
        if (table === invoice) {
          const chain = {
            where: () => chain,
            limit: async () => (params.inv ? [params.inv] : []),
          }
          return chain
        }
        if (table === invoiceItem) {
          const chain = {
            where: () => chain,
            orderBy: async () => params.items ?? [],
          }
          return chain
        }
        if (table === workspaceSettings) {
          const chain = {
            where: () => chain,
            limit: async () => (params.settings ? [params.settings] : []),
          }
          return chain
        }
        throw new Error('Unexpected table in mock db')
      },
    }),
  } as unknown as Database

  return db
}

describe('DrizzleInvoiceRepository.issue issuer snapshot', () => {
  it('freezes issuerSnapshot and computes dueDate from payment terms when missing', async () => {
    vi.useFakeTimers()
    const issuedAt = new Date('2026-02-01T12:00:00Z')
    vi.setSystemTime(issuedAt)
    try {
      const inv = makeDraftInvoice({ dueDate: null })
      const settings = makeSettingsRow({ paymentTermsDays: 30 })
      const mock = createIssueMockDb(inv, settings)
      const repo = new DrizzleInvoiceRepository(mock.db)

      const updated = await repo.issue('org-a', inv.id, 'user-1')
      const setValues = mock.getUpdateSet()

      expect(updated.status).toBe('sent')
      expect(setValues?.issuedAt).toEqual(issuedAt)
      expect(setValues?.dueDate).toEqual(computeDueDate(issuedAt, 30))
      expect(setValues?.issuerSnapshot).toEqual({
        legalName: 'Original Studio Pty Ltd',
        taxIdLabel: 'ABN',
        taxId: '12 345 678 901',
        addressLines: ['10 George St', 'Sydney NSW 2000', 'Australia'],
        bankDetails: 'BSB 062-000 / ACC 12345678',
        invoiceFooter: 'Thank you for your business.',
        paymentTermsDays: 30,
      })
      expect(mock.insertedTables).toContain(ledgerEntry)
      expect(mock.insertedTables).toContain(auditLog)
    } finally {
      vi.useRealTimers()
    }
  })

  it('preserves an explicit dueDate set on the draft invoice', async () => {
    const explicitDue = new Date('2026-06-15T00:00:00Z')
    const inv = makeDraftInvoice({ dueDate: explicitDue })
    const mock = createIssueMockDb(inv, makeSettingsRow({ paymentTermsDays: 14 }))
    const repo = new DrizzleInvoiceRepository(mock.db)

    await repo.issue('org-a', inv.id, 'user-1')
    expect(mock.getUpdateSet()?.dueDate).toEqual(explicitDue)
  })
})

describe('DrizzlePortalRepository.getInvoiceDetail', () => {
  const baseFound = {
    projectId: '22222222-2222-4222-8222-222222222222',
    organizationId: 'org-a',
    projectTitle: 'Brand Refresh',
    projectStatus: 'active',
    orgName: 'Studio A',
    clientName: 'Ada Lovelace',
    clientCompany: 'Analytical Engines',
  }

  it('returns the frozen issuerSnapshot even after workspaceSettings changes', async () => {
    const frozen: IssuerSnapshot = {
      legalName: 'Old Legal Name Pty Ltd',
      taxIdLabel: 'ABN',
      taxId: '11 111 111 111',
      addressLines: ['1 Old Rd'],
      bankDetails: 'OLD BANK',
      invoiceFooter: 'Old footer',
      paymentTermsDays: 14,
    }
    const inv = makeDraftInvoice({
      status: 'sent',
      issuedAt: new Date('2026-01-15T00:00:00Z'),
      issuerSnapshot: frozen,
    })
    const editedSettings = makeSettingsRow({
      legalName: 'Renamed Studio LLC',
      taxId: '99 999 999 999',
      bankDetails: 'NEW BANK',
    })

    const repo = new DrizzlePortalRepository(
      createPortalDetailMockDb({
        found: baseFound,
        inv,
        items: [
          {
            description: 'Discovery Sprint',
            quantity: 1,
            unitPriceMinor: 100_000,
            lineTotalMinor: 100_000,
          },
        ],
        settings: editedSettings,
      }),
    )

    const detail = await repo.getInvoiceDetail(VALID_TOKEN, inv.id)
    expect(detail.issuer).toEqual(frozen)
    expect(detail.issuerIsSnapshot).toBe(true)
    expect(detail.canPay).toBe(true)
    expect(detail.items).toHaveLength(1)
  })

  it('falls back to current profile with issuerIsSnapshot=false for legacy invoices', async () => {
    const inv = makeDraftInvoice({
      status: 'paid',
      issuedAt: new Date('2025-12-01T00:00:00Z'),
      paidAt: new Date('2025-12-10T00:00:00Z'),
      issuerSnapshot: null,
    })
    const repo = new DrizzlePortalRepository(
      createPortalDetailMockDb({
        found: baseFound,
        inv,
        settings: makeSettingsRow({ legalName: 'Current Studio Pty Ltd' }),
      }),
    )

    const detail = await repo.getInvoiceDetail(VALID_TOKEN, inv.id)
    expect(detail.issuer.legalName).toBe('Current Studio Pty Ltd')
    expect(detail.issuerIsSnapshot).toBe(false)
    expect(detail.canPay).toBe(false)
  })

  it('returns 404 for draft, void, and missing/cross-tenant invoices', async () => {
    for (const inv of [
      makeDraftInvoice({ status: 'draft' }),
      makeDraftInvoice({ status: 'void' }),
      null,
    ]) {
      const repo = new DrizzlePortalRepository(
        createPortalDetailMockDb({ found: baseFound, inv, settings: makeSettingsRow() }),
      )
      await expect(
        repo.getInvoiceDetail(VALID_TOKEN, '11111111-1111-4111-8111-111111111111'),
      ).rejects.toMatchObject({
        name: RepoError.name,
        status: 404,
      })
    }
  })
})
