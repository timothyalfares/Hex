import { z } from 'zod'
import { hasControlChars } from './validation'

export const MAX_DELIVERABLE_URL_LENGTH = 2048
export const MAX_DELIVERABLE_LABEL_LENGTH = 60

/**
 * Returns `true` only for well-formed `https://` URLs with no embedded credentials,
 * no control characters, and length within `MAX_DELIVERABLE_URL_LENGTH`.
 */
export function isSafeDeliverableUrl(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_DELIVERABLE_URL_LENGTH) return false
  if (hasControlChars(trimmed)) return false
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  if (!parsed.hostname) return false
  if (parsed.username !== '' || parsed.password !== '') return false
  return true
}

export const OptionalNullableDeliverableUrlSchema = z
  .union([
    z.null(),
    z
      .string()
      .trim()
      .transform((value) => (value.length === 0 ? null : value.replace(/^https:\/\//i, 'https://')))
      .refine((value) => value === null || isSafeDeliverableUrl(value), {
        message: 'Deliverable link must be a valid https:// URL without embedded credentials.',
      }),
  ])
  .optional()

export const OptionalNullableDeliverableLabelSchema = z
  .union([
    z.null(),
    z
      .string()
      .trim()
      .max(
        MAX_DELIVERABLE_LABEL_LENGTH,
        `Link label must be at most ${MAX_DELIVERABLE_LABEL_LENGTH} characters.`,
      )
      .transform((value) => (value.length === 0 ? null : value))
      .refine((value) => value === null || !hasControlChars(value), {
        message: 'Link label must be a single line without control characters.',
      }),
  ])
  .optional()

/**
 * Infers a crisp client-facing button label from a deliverable URL's hostname.
 */
export function inferDeliverableLinkLabel(url: string): string {
  try {
    const hostname = new URL(url).hostname.toLowerCase().replace(/^www\./, '')
    if (hostname === 'figma.com' || hostname.endsWith('.figma.com')) return 'Open Figma'
    if (hostname === 'loom.com' || hostname.endsWith('.loom.com')) return 'Watch Loom'
    if (hostname === 'linear.app' || hostname.endsWith('.linear.app')) return 'View in Linear'
    if (
      hostname === 'notion.so' ||
      hostname.endsWith('.notion.so') ||
      hostname === 'notion.site' ||
      hostname.endsWith('.notion.site')
    ) {
      return 'Open Notion'
    }
    if (hostname === 'github.com' || hostname.endsWith('.github.com')) return 'View on GitHub'
    if (hostname === 'docs.google.com') return 'Open Google Doc'
    if (hostname === 'drive.google.com') return 'Open Google Drive'
    if (
      hostname === 'vercel.app' ||
      hostname.endsWith('.vercel.app') ||
      hostname === 'netlify.app' ||
      hostname.endsWith('.netlify.app')
    ) {
      return 'Open Preview'
    }
  } catch {
    // Fall through to generic label for unexpected input.
  }
  return 'View deliverable'
}
