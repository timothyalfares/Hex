import { z } from 'zod'

/** Maximum signed 32-bit integer value supported by PostgreSQL `integer` columns. */
export const INT4_MAX = 2_147_483_647

const CALENDAR_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Strictly parses a calendar date (`YYYY-MM-DD`) into UTC midnight.
 * Rejects rollover dates such as `2026-02-31` or non-leap-year `2026-02-29`.
 */
export function parseCalendarDateUtc(raw: string): Date | null {
  const match = CALENDAR_DATE_REGEX.exec(raw)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return date
}

export const CalendarDateSchema = z
  .string()
  .trim()
  .refine((val) => parseCalendarDateUtc(val) !== null, {
    message: 'Due date must be a valid calendar date (YYYY-MM-DD).',
  })
  .transform((val) => parseCalendarDateUtc(val) as Date)

export const OptionalNullableCalendarDateSchema = z
  .union([
    z.null(),
    z
      .string()
      .trim()
      .transform((value) => (value.length === 0 ? null : value))
      .refine((value) => value === null || parseCalendarDateUtc(value) !== null, {
        message: 'Due date must be a valid calendar date (YYYY-MM-DD).',
      })
      .transform((value) => (value === null ? null : (parseCalendarDateUtc(value) as Date))),
  ])
  .optional()

/**
 * Rejects ASCII control characters (`0x00–0x1F` such as `\0`, `\n`, `\r`, `\t` and `0x7F` DEL).
 * Used on single-line inputs like `signerName` to prevent newline, email-header, or PDF-layout
 * injection when names appear in formal sign-offs, emails, or receipts.
 * Uses a char-code loop instead of a regex literal to satisfy Biome's `noControlCharactersInRegex`.
 */
export function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

export function optionalNullableText(maxLength: number, label: string) {
  return z
    .string()
    .trim()
    .max(maxLength, `${label} must be at most ${maxLength} characters.`)
    .transform((value) => (value.length === 0 ? null : value))
    .nullable()
    .optional()
}

export function queryInt(defaultValue: number, min: number, max: number) {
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
