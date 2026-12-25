import { z } from 'zod'
import { optionalNullableText } from './validation'

export const BusinessProfileSchema = z
  .object({
    legalName: optionalNullableText(120, 'Legal name'),
    taxIdLabel: z.string().trim().min(1).max(20).default('ABN'),
    taxId: optionalNullableText(40, 'Tax ID'),
    addressLine1: optionalNullableText(120, 'Address line 1'),
    addressLine2: optionalNullableText(120, 'Address line 2'),
    city: optionalNullableText(80, 'City'),
    region: optionalNullableText(80, 'Region'),
    postalCode: optionalNullableText(20, 'Postal code'),
    country: optionalNullableText(80, 'Country'),
    bankDetails: optionalNullableText(500, 'Bank details'),
    invoiceFooter: optionalNullableText(500, 'Invoice footer'),
    paymentTermsDays: z.number().int().min(0).max(365).default(14),
  })
  .strict()
export type BusinessProfileInput = z.infer<typeof BusinessProfileSchema>

/** Frozen issuer details stored on an invoice at issue time. */
export interface IssuerSnapshot {
  legalName: string | null
  taxIdLabel: string
  taxId: string | null
  addressLines: string[]
  bankDetails: string | null
  invoiceFooter: string | null
  paymentTermsDays: number
}

export interface BusinessProfileFields {
  legalName?: string | null
  taxIdLabel?: string | null
  taxId?: string | null
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  region?: string | null
  postalCode?: string | null
  country?: string | null
  bankDetails?: string | null
  invoiceFooter?: string | null
  paymentTermsDays?: number | null
}

export function buildIssuerSnapshot(p: BusinessProfileFields): IssuerSnapshot {
  const cityLine = [p.city, p.region, p.postalCode]
    .map((v) => v?.trim())
    .filter((v): v is string => !!v)
    .join(' ')
  const addressLines = [p.addressLine1, p.addressLine2, cityLine, p.country]
    .map((v) => v?.trim())
    .filter((v): v is string => !!v)
  return {
    legalName: p.legalName?.trim() || null,
    taxIdLabel: p.taxIdLabel?.trim() || 'ABN',
    taxId: p.taxId?.trim() || null,
    addressLines,
    bankDetails: p.bankDetails?.trim() || null,
    invoiceFooter: p.invoiceFooter?.trim() || null,
    paymentTermsDays: p.paymentTermsDays ?? 14,
  }
}

/** Due date = issue date + terms, in whole UTC days (no DST drift). */
export function computeDueDate(issuedAt: Date, paymentTermsDays: number): Date {
  const d = new Date(issuedAt.getTime())
  d.setUTCDate(d.getUTCDate() + paymentTermsDays)
  return d
}

/** Draft and void invoices must never be exposed to clients. */
export function isClientVisibleInvoiceStatus(status: string): boolean {
  return status !== 'draft' && status !== 'void'
}

export function canClientPayInvoice(status: string): boolean {
  return status === 'sent' || status === 'overdue'
}
