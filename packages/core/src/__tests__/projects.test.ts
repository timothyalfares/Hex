import { describe, expect, it } from 'vitest'
import { getReadableContrastColor } from '../color'
import { CurrencyMismatchError } from '../money'
import {
  CreateMilestoneSchema,
  CreateProjectSchema,
  PortalTokenSchema,
  ProjectQuerySchema,
  PublicRequestChangesSchema,
  PublicSignOffSchema,
  TransitionMilestoneStatusSchema,
  UpdateMilestoneSchema,
  UpdateProjectSchema,
  computeMilestoneSummary,
} from '../projects'
import { CalendarDateSchema, INT4_MAX, OptionalNullableCalendarDateSchema } from '../validation'

describe('project & milestone schemas and helpers', () => {
  it('validates 43-character base64url portal tokens', () => {
    const valid = 'A'.repeat(43)
    expect(PortalTokenSchema.safeParse(valid).success).toBe(true)
    expect(PortalTokenSchema.safeParse('short').success).toBe(false)
    expect(PortalTokenSchema.safeParse(`${'A'.repeat(42)}+`).success).toBe(false)
    expect(PortalTokenSchema.safeParse('A'.repeat(44)).success).toBe(false)
  })

  it('parses strict YYYY-MM-DD calendar dates and rejects invalid rollovers', () => {
    const parsed = CalendarDateSchema.parse('2026-03-15')
    expect(parsed.toISOString()).toBe('2026-03-15T00:00:00.000Z')
    expect(CalendarDateSchema.safeParse('2026-02-31').success).toBe(false)
    expect(CalendarDateSchema.safeParse('2026-02-29').success).toBe(false)
    expect(CalendarDateSchema.safeParse('2026-03-15T10:00:00Z').success).toBe(false)

    expect(OptionalNullableCalendarDateSchema.parse(undefined)).toBeUndefined()
    expect(OptionalNullableCalendarDateSchema.parse(null)).toBeNull()
    expect(OptionalNullableCalendarDateSchema.parse('  ')).toBeNull()
  })

  it('validates CreateProjectSchema and UpdateProjectSchema strictly', () => {
    const clientId = '11111111-1111-4111-8111-111111111111'
    expect(
      CreateProjectSchema.parse({
        clientId,
        title: '  Website Redesign  ',
        description: '  ',
        currency: 'AUD',
      }),
    ).toEqual({
      clientId,
      title: 'Website Redesign',
      description: null,
      currency: 'AUD',
    })

    expect(
      CreateProjectSchema.safeParse({ clientId, title: 'X', organizationId: 'org-2' }).success,
    ).toBe(false)

    expect(UpdateProjectSchema.safeParse({}).success).toBe(false)
    expect(UpdateProjectSchema.safeParse({ currency: 'EUR' }).success).toBe(false)
    expect(UpdateProjectSchema.safeParse({ clientId }).success).toBe(false)
    expect(UpdateProjectSchema.parse({ description: null })).toEqual({ description: null })
  })

  it('validates ProjectQuerySchema without coercing empty string to 0', () => {
    expect(ProjectQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 })
    expect(ProjectQuerySchema.safeParse({ offset: '' }).success).toBe(false)
    expect(ProjectQuerySchema.safeParse({ limit: '101' }).success).toBe(false)
  })

  it('validates milestone schemas, int4 bounds, and blocks agency signed_off', () => {
    expect(
      CreateMilestoneSchema.parse({
        title: 'Phase 1',
        amountMinor: 250_000,
        dueDate: '2026-05-01',
      }),
    ).toMatchObject({
      title: 'Phase 1',
      amountMinor: 250_000,
    })

    expect(CreateMilestoneSchema.safeParse({ title: 'Bad', amountMinor: -1 }).success).toBe(false)
    expect(
      CreateMilestoneSchema.safeParse({ title: 'Overflow', amountMinor: INT4_MAX + 1 }).success,
    ).toBe(false)
    expect(UpdateMilestoneSchema.safeParse({}).success).toBe(false)
    expect(UpdateMilestoneSchema.parse({ dueDate: null })).toEqual({ dueDate: null })

    expect(TransitionMilestoneStatusSchema.safeParse({ status: 'in_progress' }).success).toBe(true)
    expect(TransitionMilestoneStatusSchema.safeParse({ status: 'ready_for_review' }).success).toBe(
      true,
    )
    expect(TransitionMilestoneStatusSchema.safeParse({ status: 'signed_off' }).success).toBe(false)
  })

  it('validates public portal signer names and change request feedback', () => {
    expect(PublicSignOffSchema.parse({ signerName: '  Jane Doe  ', authorized: true })).toEqual({
      signerName: 'Jane Doe',
      authorized: true,
    })
    expect(PublicSignOffSchema.safeParse({ signerName: 'Jane Doe' }).success).toBe(false)
    expect(
      PublicSignOffSchema.safeParse({ signerName: 'Jane Doe', authorized: false }).success,
    ).toBe(false)
    expect(
      PublicSignOffSchema.safeParse({ signerName: 'Jane\nDoe', authorized: true }).success,
    ).toBe(false)
    expect(PublicSignOffSchema.safeParse({ signerName: 'A', authorized: true }).success).toBe(false)
    expect(
      PublicRequestChangesSchema.safeParse({ signerName: 'Jane Doe', note: 'no' }).success,
    ).toBe(false)
    expect(
      PublicRequestChangesSchema.parse({
        signerName: 'Jane Doe',
        note: 'Please clarify mobile breakpoints.',
      }),
    ).toEqual({
      signerName: 'Jane Doe',
      note: 'Please clarify mobile breakpoints.',
    })
  })

  it('computes milestone summary using integer minor units and rejects mismatched currencies', () => {
    const summary = computeMilestoneSummary(
      [
        { amountMinor: 100_000, currency: 'AUD', status: 'signed_off' },
        { amountMinor: 150_000, currency: 'AUD', status: 'ready_for_review' },
        { amountMinor: 50_000, currency: 'AUD', status: 'signed_off' },
      ],
      'AUD',
    )
    expect(summary).toEqual({
      currency: 'AUD',
      totalMinor: 300_000,
      signedOffMinor: 150_000,
      totalCount: 3,
      signedOffCount: 2,
    })

    expect(() =>
      computeMilestoneSummary([{ amountMinor: 100, currency: 'USD', status: 'pending' }], 'AUD'),
    ).toThrow(CurrencyMismatchError)
  })

  it('picks readable foreground contrast colors for branded UI', () => {
    expect(getReadableContrastColor('#ffffff')).toBe('#0f172a')
    expect(getReadableContrastColor('#0f172a')).toBe('#ffffff')
  })
})
