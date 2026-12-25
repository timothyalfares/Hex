import type {
  CreateProjectInvoiceInput,
  InvoiceQuery,
  MarkInvoicePaidInput,
} from '@hex/core/invoices'
import type { CurrencyCode } from '@hex/core/money'
import type { InvoiceStatus } from '@hex/core/states'
import type { invoice, invoiceItem, ledgerEntry, payment } from '../schema'

export type InvoiceRecord = typeof invoice.$inferSelect
export type InvoiceItemRecord = typeof invoiceItem.$inferSelect
export type PaymentRecord = typeof payment.$inferSelect
export type LedgerEntryRecord = typeof ledgerEntry.$inferSelect

export interface InvoiceListItem extends InvoiceRecord {
  clientName: string
  clientCompany: string | null
  projectTitle: string | null
}

export interface InvoiceListResult {
  invoices: InvoiceListItem[]
  totalCount: number
}

export interface InvoiceDetailRecord {
  invoice: InvoiceRecord
  workspaceName?: string
  client: {
    id: string
    name: string
    email: string
    company: string | null
  }
  project: {
    id: string
    title: string
    portalToken: string
  } | null
  items: InvoiceItemRecord[]
  payments: PaymentRecord[]
  ledgerEntries: LedgerEntryRecord[]
  lastRemindedAt?: Date | null
}

export interface InvoiceCsvRow {
  invoiceNumber: string
  status: InvoiceStatus
  clientName: string
  projectTitle: string | null
  currency: CurrencyCode
  subtotalMinor: number
  taxRateBps: number
  taxMinor: number
  totalMinor: number
  dueDate: Date | null
  issuedAt: Date | null
  paidAt: Date | null
  createdAt: Date
}

export interface InvoiceRepository {
  list(organizationId: string, query: InvoiceQuery): Promise<InvoiceListResult>
  findDetailById(organizationId: string, invoiceId: string): Promise<InvoiceDetailRecord | null>
  createFromProject(
    organizationId: string,
    projectId: string,
    actorId: string,
    input: CreateProjectInvoiceInput,
  ): Promise<{ invoice: InvoiceRecord; items: InvoiceItemRecord[] }>
  issue(organizationId: string, invoiceId: string, actorId: string): Promise<InvoiceRecord>
  markPaid(
    organizationId: string,
    invoiceId: string,
    actorId: string,
    input: MarkInvoicePaidInput,
  ): Promise<{ invoice: InvoiceRecord; payment: PaymentRecord }>
  voidInvoice(organizationId: string, invoiceId: string, actorId: string): Promise<InvoiceRecord>
  listForCsv(organizationId: string): Promise<InvoiceCsvRow[]>
}
