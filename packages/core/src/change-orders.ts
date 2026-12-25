import { z } from 'zod'
import {
  OptionalNullableDeliverableLabelSchema,
  OptionalNullableDeliverableUrlSchema,
} from './deliverables'
import { type CurrencyCode, type Money, addMoney, money } from './money'
import { SignerNameSchema } from './projects'
import type { ChangeOrderStatus } from './states'
import { INT4_MAX, optionalNullableText } from './validation'

export const CHANGE_ORDER_MAX_DAYS_DELTA = 3650

export function hasChangeOrderDelta(amountDeltaMinor: number, daysDelta: number): boolean {
  return amountDeltaMinor !== 0 || daysDelta !== 0
}

export const ChangeOrderAmountDeltaSchema = z
  .number()
  .int('Amount delta must be an integer in minor units.')
  .min(-INT4_MAX, `Amount delta cannot be less than -${INT4_MAX} minor units.`)
  .max(INT4_MAX, `Amount delta cannot exceed ${INT4_MAX} minor units.`)

export const ChangeOrderDaysDeltaSchema = z
  .number()
  .int('Days delta must be a whole number.')
  .min(
    -CHANGE_ORDER_MAX_DAYS_DELTA,
    `Days delta cannot be less than -${CHANGE_ORDER_MAX_DAYS_DELTA}.`,
  )
  .max(CHANGE_ORDER_MAX_DAYS_DELTA, `Days delta cannot exceed ${CHANGE_ORDER_MAX_DAYS_DELTA}.`)

export const CreateChangeOrderSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Change order title is required.')
      .max(160, 'Title is too long.'),
    description: optionalNullableText(4000, 'Description'),
    deliverableUrl: OptionalNullableDeliverableUrlSchema,
    deliverableLabel: OptionalNullableDeliverableLabelSchema,
    amountDeltaMinor: ChangeOrderAmountDeltaSchema,
    daysDelta: ChangeOrderDaysDeltaSchema.default(0),
  })
  .strict()
  .refine((data) => hasChangeOrderDelta(data.amountDeltaMinor, data.daysDelta), {
    message: 'Change order must include a price or timeline change.',
  })

export type CreateChangeOrderInput = z.infer<typeof CreateChangeOrderSchema>

export const UpdateChangeOrderSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Change order title is required.')
      .max(160, 'Title is too long.')
      .optional(),
    description: optionalNullableText(4000, 'Description'),
    deliverableUrl: OptionalNullableDeliverableUrlSchema,
    deliverableLabel: OptionalNullableDeliverableLabelSchema,
    amountDeltaMinor: ChangeOrderAmountDeltaSchema.optional(),
    daysDelta: ChangeOrderDaysDeltaSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  })

export type UpdateChangeOrderInput = z.infer<typeof UpdateChangeOrderSchema>

/**
 * Agencies may send `draft -> sent` or recall `sent -> draft`.
 * Only the zero-login client portal can `approve` or `decline` a change order.
 */
export const AgencyChangeOrderStatusSchema = z.enum(['draft', 'sent'])
export type AgencyChangeOrderStatus = z.infer<typeof AgencyChangeOrderStatusSchema>

export const TransitionChangeOrderStatusSchema = z
  .object({
    status: AgencyChangeOrderStatusSchema,
  })
  .strict()

export const PublicApproveChangeOrderSchema = z
  .object({
    signerName: SignerNameSchema,
    authorized: z.literal(true, {
      errorMap: () => ({ message: 'Please confirm you are authorized to approve.' }),
    }),
  })
  .strict()

export type PublicApproveChangeOrderInput = z.infer<typeof PublicApproveChangeOrderSchema>

export const PublicDeclineChangeOrderSchema = z
  .object({
    signerName: SignerNameSchema,
    note: optionalNullableText(1000, 'Decline note'),
  })
  .strict()

export type PublicDeclineChangeOrderInput = z.infer<typeof PublicDeclineChangeOrderSchema>

export interface ChangeOrderSummaryItem {
  amountDeltaMinor: number
  currency: CurrencyCode
  daysDelta: number
  status: ChangeOrderStatus
}

export interface ChangeOrderSummary {
  currency: CurrencyCode
  approvedDeltaMinor: number
  pendingDeltaMinor: number
  approvedDaysDelta: number
  totalCount: number
  sentCount: number
  approvedCount: number
  declinedCount: number
}

export function computeChangeOrderSummary(
  items: readonly ChangeOrderSummaryItem[],
  currency: CurrencyCode,
): ChangeOrderSummary {
  const zero = money(0, currency)
  let approvedDelta = zero
  let pendingDelta = zero
  let approvedDaysDelta = 0
  let sentCount = 0
  let approvedCount = 0
  let declinedCount = 0

  for (const item of items) {
    const itemDelta = money(item.amountDeltaMinor, item.currency)
    // Validate currency parity even on draft/declined items.
    addMoney(zero, itemDelta)

    if (item.status === 'sent') {
      pendingDelta = addMoney(pendingDelta, itemDelta)
      sentCount += 1
    } else if (item.status === 'approved') {
      approvedDelta = addMoney(approvedDelta, itemDelta)
      approvedDaysDelta += item.daysDelta
      approvedCount += 1
    } else if (item.status === 'declined') {
      declinedCount += 1
    }
  }

  return {
    currency,
    approvedDeltaMinor: approvedDelta.amountMinor,
    pendingDeltaMinor: pendingDelta.amountMinor,
    approvedDaysDelta,
    totalCount: items.length,
    sentCount,
    approvedCount,
    declinedCount,
  }
}

export function computeAdjustedScopeTotal(
  milestoneTotalMinor: number,
  approvedChangeOrderDeltaMinor: number,
  currency: CurrencyCode,
): Money {
  return addMoney(
    money(milestoneTotalMinor, currency),
    money(approvedChangeOrderDeltaMinor, currency),
  )
}
