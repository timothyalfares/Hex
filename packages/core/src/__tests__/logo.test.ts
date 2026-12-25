import { describe, expect, it } from 'vitest'
import {
  LOCAL_LOGO_PUBLIC_PREFIX,
  MAX_LOGO_BYTES,
  buildLocalLogoUrl,
  buildLogoObjectKey,
  detectLogoFormat,
  extractManagedLogoKeyFromUrl,
  isSafeLogoRenderUrl,
  mimeTypeForLogoFilename,
  validateLogoUpload,
} from '../logo'

const VALID_UUID = '550e8400-e29b-41d4-a716-446655440000'
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
])
const BLOB_HOST = 'https://abc123.public.blob.vercel-storage.com'

describe('logo validation & helpers', () => {
  it('detects PNG, JPEG, and WebP from magic bytes', () => {
    expect(detectLogoFormat(PNG_BYTES)).toEqual({ mimeType: 'image/png', ext: 'png' })
    expect(detectLogoFormat(JPEG_BYTES)).toEqual({ mimeType: 'image/jpeg', ext: 'jpg' })
    expect(detectLogoFormat(WEBP_BYTES)).toEqual({ mimeType: 'image/webp', ext: 'webp' })
  })

  it('rejects SVG, HTML, truncated buffers, and unsupported binaries', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    const html = new TextEncoder().encode('<!doctype html><script>alert(1)</script>')
    const fakeWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x41, 0x56])
    expect(detectLogoFormat(svg)).toBeNull()
    expect(detectLogoFormat(html)).toBeNull()
    expect(detectLogoFormat(fakeWebp)).toBeNull()
    expect(detectLogoFormat(new Uint8Array([0x89, 0x50]))).toBeNull()

    const result = validateLogoUpload(svg)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('UNSUPPORTED_FORMAT')
  })

  it('rejects empty files and files exceeding 2 MB', () => {
    const empty = validateLogoUpload(new Uint8Array(0))
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.code).toBe('EMPTY_FILE')

    const oversized = new Uint8Array(MAX_LOGO_BYTES + 1)
    oversized.set(PNG_BYTES, 0)
    const tooBig = validateLogoUpload(oversized)
    expect(tooBig.ok).toBe(false)
    if (!tooBig.ok) expect(tooBig.code).toBe('FILE_TOO_LARGE')

    const exact = new Uint8Array(MAX_LOGO_BYTES)
    exact.set(PNG_BYTES, 0)
    const ok = validateLogoUpload(exact)
    expect(ok).toEqual({
      ok: true,
      mimeType: 'image/png',
      ext: 'png',
      sizeBytes: MAX_LOGO_BYTES,
    })
  })

  it('builds validated tenant-scoped keys and local URLs', () => {
    expect(buildLogoObjectKey('org_abc-123', VALID_UUID.toUpperCase(), 'png')).toBe(
      `orgs/org_abc-123/logo-${VALID_UUID}.png`,
    )
    expect(() => buildLogoObjectKey('../evil', VALID_UUID, 'png')).toThrow()
    expect(() => buildLogoObjectKey('org_1', 'not-a-uuid', 'png')).toThrow()

    expect(buildLocalLogoUrl('org_1', `logo-${VALID_UUID}.webp`)).toBe(
      `${LOCAL_LOGO_PUBLIC_PREFIX}/org_1/logo-${VALID_UUID}.webp`,
    )
    expect(() => buildLocalLogoUrl('org_1', 'evil.svg')).toThrow()
    expect(mimeTypeForLogoFilename(`logo-${VALID_UUID}.jpg`)).toBe('image/jpeg')
    expect(mimeTypeForLogoFilename(`logo-${VALID_UUID}.svg`)).toBeNull()
  })

  it('extracts managed keys strictly for the matching tenant and trusted origin', () => {
    const validRemote = `${BLOB_HOST}/orgs/org_1/logo-${VALID_UUID}.png`
    expect(extractManagedLogoKeyFromUrl(validRemote, 'org_1')).toBe(
      `orgs/org_1/logo-${VALID_UUID}.png`,
    )
    // Cross-tenant URL rejected
    expect(extractManagedLogoKeyFromUrl(validRemote, 'org_2')).toBeNull()
    // Untrusted host rejected
    expect(
      extractManagedLogoKeyFromUrl(
        `https://evil.example/orgs/org_1/logo-${VALID_UUID}.png`,
        'org_1',
      ),
    ).toBeNull()
    // Query/hash rejected
    expect(extractManagedLogoKeyFromUrl(`${validRemote}?x=1`, 'org_1')).toBeNull()
    // HTTP rejected
    expect(
      extractManagedLogoKeyFromUrl(
        `http://abc123.public.blob.vercel-storage.com/orgs/org_1/logo-${VALID_UUID}.png`,
        'org_1',
      ),
    ).toBeNull()

    // Explicit allowed origin override
    expect(
      extractManagedLogoKeyFromUrl(
        `https://cdn.hex.app/orgs/org_1/logo-${VALID_UUID}.png`,
        'org_1',
        {
          allowedOrigins: ['https://cdn.hex.app'],
        },
      ),
    ).toBe(`orgs/org_1/logo-${VALID_UUID}.png`)

    // Local relative URL only allowed when opted in
    const localUrl = `${LOCAL_LOGO_PUBLIC_PREFIX}/org_1/logo-${VALID_UUID}.webp`
    expect(extractManagedLogoKeyFromUrl(localUrl, 'org_1')).toBeNull()
    expect(extractManagedLogoKeyFromUrl(localUrl, 'org_1', { allowRelativeLocal: true })).toBe(
      `orgs/org_1/logo-${VALID_UUID}.webp`,
    )
    expect(extractManagedLogoKeyFromUrl(localUrl, 'org_2', { allowRelativeLocal: true })).toBeNull()
  })

  it('validates safe render URLs for img src', () => {
    expect(isSafeLogoRenderUrl(`${BLOB_HOST}/orgs/org_1/logo-${VALID_UUID}.png`)).toBe(true)
    expect(isSafeLogoRenderUrl(`${LOCAL_LOGO_PUBLIC_PREFIX}/org_1/logo-${VALID_UUID}.jpg`)).toBe(
      true,
    )
    expect(isSafeLogoRenderUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeLogoRenderUrl('data:image/svg+xml,<svg/>')).toBe(false)
    expect(isSafeLogoRenderUrl(`https://tracker.evil/orgs/org_1/logo-${VALID_UUID}.png`)).toBe(
      false,
    )
    expect(isSafeLogoRenderUrl(`${BLOB_HOST}/orgs/org_1/logo-${VALID_UUID}.svg`)).toBe(false)
    expect(
      isSafeLogoRenderUrl(`${LOCAL_LOGO_PUBLIC_PREFIX}/org_1/../secret/logo-${VALID_UUID}.png`),
    ).toBe(false)
  })
})
