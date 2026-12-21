import { describe, expect, it } from 'vitest'
import {
  ClientQuerySchema,
  CreateClientSchema,
  UpdateClientSchema,
  UpdateWorkspaceSettingsSchema,
  escapeLikePattern,
  hasAdminRole,
  normalizeOrgSlug,
  parseRoleList,
  validateOrgSlug,
} from '../schemas'

describe('core schemas & helpers', () => {
  it('parses comma-separated member roles with whitespace normalization', () => {
    expect(parseRoleList('owner')).toEqual(['owner'])
    expect(parseRoleList(' admin, member ,admin ')).toEqual(['admin', 'member'])
    expect(parseRoleList('')).toEqual([])
    expect(parseRoleList(null)).toEqual([])
    expect(hasAdminRole(parseRoleList('admin,member'))).toBe(true)
    expect(hasAdminRole(parseRoleList(' owner '))).toBe(true)
    expect(hasAdminRole(parseRoleList('member'))).toBe(false)
  })

  it('normalizes and validates workspace slugs including reserved routes', () => {
    expect(normalizeOrgSlug('  Acme Studio & Co! ')).toBe('acme-studio-co')
    expect(validateOrgSlug('acme-studio')).toEqual({ valid: true, slug: 'acme-studio' })
    expect(validateOrgSlug('dashboard').valid).toBe(false)
    expect(validateOrgSlug('api').valid).toBe(false)
    expect(validateOrgSlug('p').valid).toBe(false)
    expect(validateOrgSlug('Acme').valid).toBe(false)
    expect(validateOrgSlug('a/b').valid).toBe(false)
    expect(validateOrgSlug('-bad').valid).toBe(false)
  })

  it('escapes SQL LIKE/ILIKE metacharacters', () => {
    expect(escapeLikePattern('100%_match\\test')).toBe('100\\%\\_match\\\\test')
  })

  it('validates CreateClientSchema strictly and normalizes email & optional fields', () => {
    const parsed = CreateClientSchema.parse({
      name: '  Alice Smith  ',
      email: '  Alice@Example.COM ',
      company: '   ',
      phone: '+61 400 000 000',
    })
    expect(parsed).toEqual({
      name: 'Alice Smith',
      email: 'alice@example.com',
      company: null,
      phone: '+61 400 000 000',
    })

    // Reject unknown fields such as client-supplied organizationId
    expect(
      CreateClientSchema.safeParse({
        name: 'Alice',
        email: 'alice@example.com',
        organizationId: 'org-evil',
      }).success,
    ).toBe(false)

    expect(CreateClientSchema.safeParse({ name: 'Alice', email: 'not-an-email' }).success).toBe(
      false,
    )
  })

  it('validates UpdateClientSchema distinguishing undefined vs null vs empty body', () => {
    expect(UpdateClientSchema.safeParse({}).success).toBe(false)
    expect(UpdateClientSchema.parse({ company: null })).toEqual({ company: null })
    expect(UpdateClientSchema.parse({ notes: '  ' })).toEqual({ notes: null })
    expect(UpdateClientSchema.parse({ name: 'Updated' })).toEqual({ name: 'Updated' })
    expect(UpdateClientSchema.safeParse({ name: 'X', organizationId: 'org-2' }).success).toBe(false)
  })

  it('validates ClientQuerySchema without coercing empty string to 0', () => {
    expect(ClientQuerySchema.parse({})).toEqual({ q: undefined, limit: 50, offset: 0 })
    expect(ClientQuerySchema.parse({ q: '  ', limit: '25', offset: '10' })).toEqual({
      q: undefined,
      limit: 25,
      offset: 10,
    })
    expect(ClientQuerySchema.safeParse({ offset: '' }).success).toBe(false)
    expect(ClientQuerySchema.safeParse({ limit: '' }).success).toBe(false)
    expect(ClientQuerySchema.safeParse({ limit: '101' }).success).toBe(false)
    expect(ClientQuerySchema.safeParse({ q: 'x'.repeat(101) }).success).toBe(false)
  })

  it('validates UpdateWorkspaceSettingsSchema strictly', () => {
    expect(UpdateWorkspaceSettingsSchema.safeParse({}).success).toBe(false)
    expect(
      UpdateWorkspaceSettingsSchema.parse({
        defaultCurrency: 'AUD',
        brandColor: '#1d4ed8',
        invoicePrefix: ' hex- ',
        defaultTaxRateBps: 1000,
      }),
    ).toEqual({
      defaultCurrency: 'AUD',
      brandColor: '#1d4ed8',
      invoicePrefix: 'HEX-',
      defaultTaxRateBps: 1000,
    })
    expect(UpdateWorkspaceSettingsSchema.safeParse({ brandColor: 'red' }).success).toBe(false)
    expect(UpdateWorkspaceSettingsSchema.safeParse({ invoicePrefix: 'a/b' }).success).toBe(false)
    expect(UpdateWorkspaceSettingsSchema.safeParse({ defaultTaxRateBps: 10001 }).success).toBe(
      false,
    )
    expect(UpdateWorkspaceSettingsSchema.safeParse({ defaultCurrency: 'XYZ' }).success).toBe(false)
  })
})
