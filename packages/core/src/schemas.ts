import { z } from 'zod'
import { type CurrencyCode, CurrencyCodeSchema } from './money'

export const WORKSPACE_ROLES = ['owner', 'admin', 'member'] as const
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number]

/**
 * Parses Better Auth's comma-separated `member.role` string into normalized unique roles.
 * Example: " admin, member " -> ["admin", "member"]
 */
export function parseRoleList(raw: string | null | undefined): string[] {
  if (!raw) return []
  const seen = new Set<string>()
  for (const part of raw.split(',')) {
    const normalized = part.trim().toLowerCase()
    if (normalized.length > 0) {
      seen.add(normalized)
    }
  }
  return Array.from(seen)
}

export function hasAdminRole(roles: readonly string[]): boolean {
  return roles.includes('owner') || roles.includes('admin')
}

export const RESERVED_ORG_SLUGS = new Set([
  'api',
  'auth',
  'dashboard',
  'login',
  'signup',
  'onboarding',
  'p',
  'settings',
  'health',
  'static',
  '_next',
])

const ORG_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function normalizeOrgSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export type SlugValidationResult = { valid: true; slug: string } | { valid: false; reason: string }

export function validateOrgSlug(raw: string): SlugValidationResult {
  const slug = raw.trim()
  if (slug.length < 2 || slug.length > 48) {
    return { valid: false, reason: 'Workspace URL slug must be between 2 and 48 characters.' }
  }
  if (!ORG_SLUG_REGEX.test(slug)) {
    return {
      valid: false,
      reason: 'Workspace URL slug may only contain lowercase letters, numbers, and hyphens.',
    }
  }
  if (RESERVED_ORG_SLUGS.has(slug)) {
    return { valid: false, reason: `Workspace URL slug "${slug}" is reserved.` }
  }
  return { valid: true, slug }
}

/**
 * Escapes PostgreSQL LIKE/ILIKE metacharacters (`\`, `%`, `_`).
 * Always pair with `ESCAPE '\\'` in SQL queries.
 */
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&')
}

export const UuidParamSchema = z.string().uuid('Invalid identifier format')

export const NormalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(255, 'Email is too long')
  .email('Invalid email address')

function optionalNullableText(maxLength: number, label: string) {
  return z
    .string()
    .trim()
    .max(maxLength, `${label} must be at most ${maxLength} characters`)
    .transform((value) => (value.length === 0 ? null : value))
    .nullable()
    .optional()
}

export const CreateClientSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120, 'Name is too long'),
    email: NormalizedEmailSchema,
    company: optionalNullableText(120, 'Company'),
    phone: optionalNullableText(40, 'Phone'),
    notes: optionalNullableText(2000, 'Notes'),
  })
  .strict()

export type CreateClientInput = z.infer<typeof CreateClientSchema>

export const UpdateClientSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120, 'Name is too long').optional(),
    email: NormalizedEmailSchema.optional(),
    company: optionalNullableText(120, 'Company'),
    phone: optionalNullableText(40, 'Phone'),
    notes: optionalNullableText(2000, 'Notes'),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  })

export type UpdateClientInput = z.infer<typeof UpdateClientSchema>

function queryInt(defaultValue: number, min: number, max: number) {
  return z.preprocess((value) => {
    if (value === undefined) return defaultValue
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed.length === 0) return Number.NaN
      if (!/^\d+$/.test(trimmed)) return Number.NaN
      return Number(trimmed)
    }
    return value
  }, z.number().int().min(min).max(max))
}

export const ClientQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100, 'Search query must be at most 100 characters')
    .transform((value) => (value.length === 0 ? undefined : value))
    .optional(),
  limit: queryInt(50, 1, 100),
  offset: queryInt(0, 0, 100_000),
})

export type ClientQuery = z.infer<typeof ClientQuerySchema>

export const BRAND_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/
export const INVOICE_PREFIX_REGEX = /^[A-Z0-9-]{1,12}$/

export interface WorkspaceSettingsValues {
  defaultCurrency: CurrencyCode
  brandColor: string
  invoicePrefix: string
  defaultTaxRateBps: number
}

export const WORKSPACE_SETTINGS_DEFAULTS: WorkspaceSettingsValues = {
  defaultCurrency: 'USD',
  brandColor: '#0f172a',
  invoicePrefix: 'INV',
  defaultTaxRateBps: 0,
}

export const UpdateWorkspaceSettingsSchema = z
  .object({
    defaultCurrency: CurrencyCodeSchema.optional(),
    brandColor: z
      .string()
      .trim()
      .regex(BRAND_COLOR_REGEX, 'Brand color must be a valid 6-digit hex color (e.g. #0f172a).')
      .optional(),
    invoicePrefix: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .refine((value) => INVOICE_PREFIX_REGEX.test(value), {
        message: 'Invoice prefix must be 1–12 uppercase letters, numbers, or hyphens.',
      })
      .optional(),
    defaultTaxRateBps: z
      .number()
      .int('Tax rate must be an integer in basis points.')
      .min(0, 'Tax rate cannot be negative.')
      .max(10_000, 'Tax rate cannot exceed 100% (10000 bps).')
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one setting must be provided for update.',
  })

export type UpdateWorkspaceSettingsInput = z.infer<typeof UpdateWorkspaceSettingsSchema>

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'NO_ACTIVE_WORKSPACE'
  | 'WORKSPACE_ACCESS_REVOKED'
  | 'FORBIDDEN_ROLE'
  | 'CSRF_FORBIDDEN'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'DUPLICATE_EMAIL'
  | 'CLIENT_HAS_LINKED_RECORDS'
  | 'INTERNAL_ERROR'

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode
    message: string
    fieldErrors?: Record<string, string[] | undefined>
  }
}
