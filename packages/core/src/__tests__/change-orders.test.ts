import { describe, expect, it } from 'vitest'
import {
  CHANGE_ORDER_MAX_DAYS_DELTA,
  CreateChangeOrderSchema,
  PublicApproveChangeOrderSchema,
  PublicDeclineChangeOrderSchema,
  TransitionChangeOrderStatusSchema,
  UpdateChangeOrderSchema,
  computeAdjustedScopeTotal,
  computeChangeOrderSummary,
} from '../change-orders'
import { CurrencyMismatchError } from '../money'
import { INT4_MAX } from '../validation'

describe('change order schemas and helpers', () => {
  it('validates CreateChangeOrderSchema for add-ons, schedule-only changes, credits, and no-op guard', () => {
    expect(
      CreateChangeOrderSchema.parse({
        title: '  Add HubSpot sync  ',
        description: '  ',
        amountDeltaMinor: 250_000,
      }),
    ).toEqual({
      title: 'Add HubSpot sync',
      description: null,
      amountDeltaMinor: 250_000,
      daysDelta: 0,
    })

    // $0 schedule-only extension
    expect(
      CreateChangeOrderSchema.parse({
        title: 'Extend discovery review',
        amountDeltaMinor: 0,
        daysDelta: 5,
      }),
    ).toEqual({
      title: 'Extend discovery review',
      amountDeltaMinor: 0,
      daysDelta: 5,
    })

    // Negative scope credit
    expect(
      CreateChangeOrderSchema.parse({
        title: 'Remove blog migration',
        amountDeltaMinor: -50_000,
        daysDelta: -2,
      }),
    ).toEqual({
      title: 'Remove blog migration',
      amountDeltaMinor: -50_000,
      daysDelta: -2,
    })

    // No-op ($0 and 0 days) rejected
    expect(
      CreateChangeOrderSchema.safeParse({
        title: 'No change',
        amountDeltaMinor: 0,
        daysDelta: 0,
      }).success,
    ).toBe(false)

    // Bounds & strictness
    expect(
      CreateChangeOrderSchema.safeParse({
        title: 'Too high',
        amountDeltaMinor: INT4_MAX + 1,
      }).success,
    ).toBe(false)
    expect(
      CreateChangeOrderSchema.safeParse({
        title: 'Too low',
        amountDeltaMinor: -(INT4_MAX + 1),
      }).success,
    ).toBe(false)
    expect(
      CreateChangeOrderSchema.safeParse({
        title: 'Too many days',
        amountDeltaMinor: 0,
        daysDelta: CHANGE_ORDER_MAX_DAYS_DELTA + 1,
      }).success,
    ).toBe(false)
    expect(
      CreateChangeOrderSchema.safeParse({
        title: 'Too few days',
        amountDeltaMinor: 0,
        daysDelta: -(CHANGE_ORDER_MAX_DAYS_DELTA + 1),
      }).success,
    ).toBe(false)
    expect(
      CreateChangeOrderSchema.safeParse({
        title: 'Spoof currency',
        amountDeltaMinor: 1000,
        currency: 'USD',
      }).success,
    ).toBe(false)
    expect(
      CreateChangeOrderSchema.safeParse({
        title: 'Spoof org',
        amountDeltaMinor: 1000,
        organizationId: 'org-2',
      }).success,
    ).toBe(false)
    expect(
      CreateChangeOrderSchema.safeParse({
        title: 'Spoof status',
        amountDeltaMinor: 1000,
        status: 'approved',
      }).success,
    ).toBe(false)
  })

  it('validates UpdateChangeOrderSchema strictly and allows null clears', () => {
    expect(UpdateChangeOrderSchema.safeParse({}).success).toBe(false)
    expect(UpdateChangeOrderSchema.safeParse({ currency: 'EUR' }).success).toBe(false)
    expect(UpdateChangeOrderSchema.safeParse({ status: 'sent' }).success).toBe(false)
    expect(UpdateChangeOrderSchema.parse({ description: null })).toEqual({ description: null })
    expect(UpdateChangeOrderSchema.parse({ amountDeltaMinor: -10_000, daysDelta: -1 })).toEqual({
      amountDeltaMinor: -10_000,
      daysDelta: -1,
    })
  })

  it('blocks agency transitions to approved or declined', () => {
    expect(TransitionChangeOrderStatusSchema.safeParse({ status: 'draft' }).success).toBe(true)
    expect(TransitionChangeOrderStatusSchema.safeParse({ status: 'sent' }).success).toBe(true)
    expect(TransitionChangeOrderStatusSchema.safeParse({ status: 'approved' }).success).toBe(false)
    expect(TransitionChangeOrderStatusSchema.safeParse({ status: 'declined' }).success).toBe(false)
  })

  it('validates public approve and decline schemas', () => {
    expect(
      PublicApproveChangeOrderSchema.parse({ signerName: '  Jane Doe  ', authorized: true }),
    ).toEqual({
      signerName: 'Jane Doe',
      authorized: true,
    })
    expect(PublicApproveChangeOrderSchema.safeParse({ signerName: 'Jane Doe' }).success).toBe(false)
    expect(
      PublicApproveChangeOrderSchema.safeParse({ signerName: 'Jane Doe', authorized: false })
        .success,
    ).toBe(false)
    expect(
      PublicApproveChangeOrderSchema.safeParse({ signerName: 'Jane\nDoe', authorized: true })
        .success,
    ).toBe(false)
    expect(
      PublicApproveChangeOrderSchema.safeParse({
        signerName: 'Jane Doe',
        authorized: true,
        extra: true,
      }).success,
    ).toBe(false)

    expect(PublicDeclineChangeOrderSchema.parse({ signerName: 'Jane Doe' })).toEqual({
      signerName: 'Jane Doe',
    })
    expect(PublicDeclineChangeOrderSchema.parse({ signerName: 'Jane Doe', note: '   ' })).toEqual({
      signerName: 'Jane Doe',
      note: null,
    })
    expect(PublicDeclineChangeOrderSchema.parse({ signerName: 'Jane Doe', note: null })).toEqual({
      signerName: 'Jane Doe',
      note: null,
    })
    expect(
      PublicDeclineChangeOrderSchema.parse({
        signerName: 'Jane Doe',
        note: '  Deferring until Q3.  ',
      }),
    ).toEqual({
      signerName: 'Jane Doe',
      note: 'Deferring until Q3.',
    })
    expect(
      PublicDeclineChangeOrderSchema.safeParse({
        signerName: 'Jane Doe',
        note: 'x'.repeat(1001),
      }).success,
    ).toBe(false)
    expect(
      PublicDeclineChangeOrderSchema.safeParse({
        signerName: 'Jane Doe',
        extra: true,
      }).success,
    ).toBe(false)
  })

  it('computes change order summary and adjusted scope total in integer minor units', () => {
    const summary = computeChangeOrderSummary(
      [
        { amountDeltaMinor: 250_000, currency: 'AUD', daysDelta: 5, status: 'approved' },
        { amountDeltaMinor: -50_000, currency: 'AUD', daysDelta: -2, status: 'approved' },
        { amountDeltaMinor: 100_000, currency: 'AUD', daysDelta: 3, status: 'sent' },
        { amountDeltaMinor: 75_000, currency: 'AUD', daysDelta: 2, status: 'declined' },
        { amountDeltaMinor: 30_000, currency: 'AUD', daysDelta: 1, status: 'draft' },
      ],
      'AUD',
    )

    expect(summary).toEqual({
      currency: 'AUD',
      approvedDeltaMinor: 200_000,
      pendingDeltaMinor: 100_000,
      approvedDaysDelta: 3,
      totalCount: 5,
      sentCount: 1,
      approvedCount: 2,
      declinedCount: 1,
    })

    expect(computeAdjustedScopeTotal(1_000_000, summary.approvedDeltaMinor, 'AUD')).toEqual({
      amountMinor: 1_200_000,
      currency: 'AUD',
    })

    // Mismatched currency throws even on draft/declined rows
    expect(() =>
      computeChangeOrderSummary(
        [{ amountDeltaMinor: 100, currency: 'USD', daysDelta: 0, status: 'draft' }],
        'AUD',
      ),
    ).toThrow(CurrencyMismatchError)
  })
})
