import { z } from 'zod'
import {
  OptionalNullableDeliverableLabelSchema,
  OptionalNullableDeliverableUrlSchema,
} from './deliverables'
import { type CurrencyCode, CurrencyCodeSchema, addMoney, money } from './money'
import { type MilestoneStatus, ProjectStatusSchema } from './states'
import {
  INT4_MAX,
  OptionalNullableCalendarDateSchema,
  hasControlChars,
  optionalNullableText,
  queryInt,
} from './validation'

export const PORTAL_TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/
export const PortalTokenSchema = z
  .string()
  .regex(PORTAL_TOKEN_REGEX, 'Invalid portal token format.')

export const SignerNameSchema = z
  .string()
  .trim()
  .max(120, 'Full name must be at most 120 characters.')
  .refine((value) => Array.from(value).length >= 2, {
    message: 'Full name must be at least 2 characters.',
  })
  .refine((value) => !hasControlChars(value), {
    message: 'Full name must be a single line without control characters.',
  })

export const CreateProjectSchema = z
  .object({
    clientId: z.string().uuid('Invalid client identifier.'),
    title: z.string().trim().min(1, 'Project title is required.').max(160, 'Title is too long.'),
    description: optionalNullableText(4000, 'Description'),
    currency: CurrencyCodeSchema.optional(),
  })
  .strict()

export type CreateProjectInput = z.infer<typeof CreateProjectSchema>

export const UpdateProjectSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Project title is required.')
      .max(160, 'Title is too long.')
      .optional(),
    description: optionalNullableText(4000, 'Description'),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  })

export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>

export const TransitionProjectStatusSchema = z
  .object({
    status: ProjectStatusSchema,
  })
  .strict()

export const ProjectQuerySchema = z.object({
  status: ProjectStatusSchema.optional(),
  clientId: z.string().uuid('Invalid client identifier.').optional(),
  q: z
    .string()
    .trim()
    .max(100, 'Search query must be at most 100 characters.')
    .transform((value) => (value.length === 0 ? undefined : value))
    .optional(),
  limit: queryInt(50, 1, 100),
  offset: queryInt(0, 0, 100_000),
})

export type ProjectQuery = z.infer<typeof ProjectQuerySchema>

export const CreateMilestoneSchema = z
  .object({
    title: z.string().trim().min(1, 'Milestone title is required.').max(160, 'Title is too long.'),
    description: optionalNullableText(4000, 'Description'),
    deliverableUrl: OptionalNullableDeliverableUrlSchema,
    deliverableLabel: OptionalNullableDeliverableLabelSchema,
    dueDate: OptionalNullableCalendarDateSchema,
    amountMinor: z
      .number()
      .int('Amount must be an integer in minor units.')
      .min(0, 'Amount cannot be negative.')
      .max(INT4_MAX, `Amount cannot exceed ${INT4_MAX} minor units.`),
    sortOrder: z
      .number()
      .int('Sort order must be an integer.')
      .min(0, 'Sort order cannot be negative.')
      .max(INT4_MAX, `Sort order cannot exceed ${INT4_MAX}.`)
      .optional(),
  })
  .strict()

export type CreateMilestoneInput = z.infer<typeof CreateMilestoneSchema>

export const UpdateMilestoneSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Milestone title is required.')
      .max(160, 'Title is too long.')
      .optional(),
    description: optionalNullableText(4000, 'Description'),
    deliverableUrl: OptionalNullableDeliverableUrlSchema,
    deliverableLabel: OptionalNullableDeliverableLabelSchema,
    dueDate: OptionalNullableCalendarDateSchema,
    amountMinor: z
      .number()
      .int('Amount must be an integer in minor units.')
      .min(0, 'Amount cannot be negative.')
      .max(INT4_MAX, `Amount cannot exceed ${INT4_MAX} minor units.`)
      .optional(),
    sortOrder: z
      .number()
      .int('Sort order must be an integer.')
      .min(0, 'Sort order cannot be negative.')
      .max(INT4_MAX, `Sort order cannot exceed ${INT4_MAX}.`)
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  })

export type UpdateMilestoneInput = z.infer<typeof UpdateMilestoneSchema>

/**
 * Agencies may transition milestones between `pending`, `in_progress`, and `ready_for_review`
 * (including recalling `ready_for_review -> in_progress`). Only the client portal can sign off.
 */
export const AgencyMilestoneStatusSchema = z.enum(['pending', 'in_progress', 'ready_for_review'])
export type AgencyMilestoneStatus = z.infer<typeof AgencyMilestoneStatusSchema>

export const TransitionMilestoneStatusSchema = z
  .object({
    status: AgencyMilestoneStatusSchema,
  })
  .strict()

export const PublicSignOffSchema = z
  .object({
    signerName: SignerNameSchema,
    authorized: z.literal(true, {
      errorMap: () => ({ message: 'Please confirm you are authorized to approve.' }),
    }),
  })
  .strict()

export type PublicSignOffInput = z.infer<typeof PublicSignOffSchema>

export const PublicRequestChangesSchema = z
  .object({
    signerName: SignerNameSchema,
    note: z
      .string()
      .trim()
      .min(5, 'Please include at least 5 characters of feedback.')
      .max(1000, 'Feedback note must be at most 1000 characters.'),
  })
  .strict()

export type PublicRequestChangesInput = z.infer<typeof PublicRequestChangesSchema>

export interface MilestoneSummaryItem {
  amountMinor: number
  currency: CurrencyCode
  status: MilestoneStatus
}

export interface MilestoneSummary {
  currency: CurrencyCode
  totalMinor: number
  signedOffMinor: number
  totalCount: number
  signedOffCount: number
}

export function computeMilestoneSummary(
  items: readonly MilestoneSummaryItem[],
  currency: CurrencyCode,
): MilestoneSummary {
  let total = money(0, currency)
  let signedOff = money(0, currency)
  let signedOffCount = 0

  for (const item of items) {
    const itemAmount = money(item.amountMinor, item.currency)
    total = addMoney(total, itemAmount)
    if (item.status === 'signed_off') {
      signedOff = addMoney(signedOff, itemAmount)
      signedOffCount += 1
    }
  }

  return {
    currency,
    totalMinor: total.amountMinor,
    signedOffMinor: signedOff.amountMinor,
    totalCount: items.length,
    signedOffCount,
  }
}
