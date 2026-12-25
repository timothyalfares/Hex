import { describe, expect, it } from 'vitest'
import {
  MAX_DELIVERABLE_LABEL_LENGTH,
  MAX_DELIVERABLE_URL_LENGTH,
  OptionalNullableDeliverableLabelSchema,
  OptionalNullableDeliverableUrlSchema,
  inferDeliverableLinkLabel,
  isSafeDeliverableUrl,
} from '../deliverables'

describe('@hex/core/deliverables', () => {
  it('accepts valid https URLs and normalizes empty strings to null', () => {
    expect(isSafeDeliverableUrl('https://www.figma.com/file/abc123/Design')).toBe(true)
    expect(isSafeDeliverableUrl('https://staging.acme.example/v2?tab=home#hero')).toBe(true)
    expect(OptionalNullableDeliverableUrlSchema.parse('')).toBeNull()
    expect(OptionalNullableDeliverableUrlSchema.parse('   ')).toBeNull()
    expect(OptionalNullableDeliverableUrlSchema.parse(null)).toBeNull()
    expect(OptionalNullableDeliverableUrlSchema.parse(undefined)).toBeUndefined()
    expect(OptionalNullableDeliverableUrlSchema.parse('  https://loom.com/share/123  ')).toBe(
      'https://loom.com/share/123',
    )
    // Normalize uppercase HTTPS:// scheme so Postgres CHECK (~ '^https://') always passes.
    expect(OptionalNullableDeliverableUrlSchema.parse('HTTPS://www.figma.com/file/1')).toBe(
      'https://www.figma.com/file/1',
    )
  })

  it('rejects non-https schemes, credentials, control chars, malformed, and overlong URLs', () => {
    const badUrls = [
      'http://figma.com/file/abc',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'https://user:pass@figma.com/file/abc',
      'https://google.com@evil.example/phish',
      'https://figma.com/file/\nabc',
      'not-a-url',
      `https://example.com/${'a'.repeat(MAX_DELIVERABLE_URL_LENGTH)}`,
    ]
    for (const url of badUrls) {
      expect(isSafeDeliverableUrl(url)).toBe(false)
      expect(OptionalNullableDeliverableUrlSchema.safeParse(url).success).toBe(false)
    }
  })

  it('validates optional deliverable labels strictly', () => {
    expect(OptionalNullableDeliverableLabelSchema.parse('')).toBeNull()
    expect(OptionalNullableDeliverableLabelSchema.parse('  Figma Prototype  ')).toBe(
      'Figma Prototype',
    )
    expect(
      OptionalNullableDeliverableLabelSchema.safeParse('a'.repeat(MAX_DELIVERABLE_LABEL_LENGTH + 1))
        .success,
    ).toBe(false)
    expect(OptionalNullableDeliverableLabelSchema.safeParse('Line 1\nLine 2').success).toBe(false)
  })

  it('infers friendly button labels from known hostnames', () => {
    expect(inferDeliverableLinkLabel('https://www.figma.com/design/xyz')).toBe('Open Figma')
    expect(inferDeliverableLinkLabel('https://www.loom.com/share/xyz')).toBe('Watch Loom')
    expect(inferDeliverableLinkLabel('https://linear.app/team/issue/HEX-1')).toBe('View in Linear')
    expect(inferDeliverableLinkLabel('https://app.notion.so/page')).toBe('Open Notion')
    expect(inferDeliverableLinkLabel('https://github.com/org/repo/pull/1')).toBe('View on GitHub')
    expect(inferDeliverableLinkLabel('https://docs.google.com/document/d/1')).toBe(
      'Open Google Doc',
    )
    expect(inferDeliverableLinkLabel('https://drive.google.com/drive/folders/1')).toBe(
      'Open Google Drive',
    )
    expect(inferDeliverableLinkLabel('https://preview-abc.vercel.app')).toBe('Open Preview')
    expect(inferDeliverableLinkLabel('https://staging.acme.com')).toBe('View deliverable')
    expect(inferDeliverableLinkLabel('invalid')).toBe('View deliverable')
  })
})
