export const MAX_LOGO_BYTES = 2 * 1024 * 1024

export const ALLOWED_LOGO_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export type LogoMimeType = (typeof ALLOWED_LOGO_MIME_TYPES)[number]

export type LogoExtension = 'png' | 'jpg' | 'webp'

export const LOGO_FILENAME_RE =
  /^logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/i

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const SAFE_ORG_ID_RE = /^[A-Za-z0-9_-]{1,128}$/

export const LOCAL_LOGO_PUBLIC_PREFIX = '/api/public/logos'

export const VERCEL_BLOB_HOST_SUFFIX = '.public.blob.vercel-storage.com'

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff]
const WEBP_RIFF = [0x52, 0x49, 0x46, 0x46]
const WEBP_MARKER = [0x57, 0x45, 0x42, 0x50]

export const LOGO_EXT_TO_MIME: Record<LogoExtension, LogoMimeType> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
}

function matchesBytes(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false
  for (let i = 0; i < signature.length; i++) {
    if (bytes[offset + i] !== signature[i]) return false
  }
  return true
}

/**
 * Detects a supported raster logo format purely from binary magic bytes.
 * Never trusts client Content-Type headers or filenames. Explicitly rejects SVG/HTML.
 */
export function detectLogoFormat(
  bytes: Uint8Array,
): { mimeType: LogoMimeType; ext: LogoExtension } | null {
  if (matchesBytes(bytes, PNG_SIGNATURE)) {
    return { mimeType: 'image/png', ext: 'png' }
  }
  if (matchesBytes(bytes, JPEG_SIGNATURE)) {
    return { mimeType: 'image/jpeg', ext: 'jpg' }
  }
  if (
    bytes.length >= 12 &&
    matchesBytes(bytes, WEBP_RIFF, 0) &&
    matchesBytes(bytes, WEBP_MARKER, 8)
  ) {
    return { mimeType: 'image/webp', ext: 'webp' }
  }
  return null
}

export type LogoValidationResult =
  | {
      ok: true
      mimeType: LogoMimeType
      ext: LogoExtension
      sizeBytes: number
    }
  | {
      ok: false
      code: 'EMPTY_FILE' | 'FILE_TOO_LARGE' | 'UNSUPPORTED_FORMAT'
      message: string
    }

export function validateLogoUpload(bytes: Uint8Array): LogoValidationResult {
  if (bytes.byteLength === 0) {
    return {
      ok: false,
      code: 'EMPTY_FILE',
      message: 'Logo file is empty.',
    }
  }
  if (bytes.byteLength > MAX_LOGO_BYTES) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: 'Logo image must be 2 MB or smaller.',
    }
  }
  const detected = detectLogoFormat(bytes)
  if (!detected) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FORMAT',
      message: 'Logo must be a valid PNG, JPEG, or WebP image (SVG is not supported).',
    }
  }
  return {
    ok: true,
    mimeType: detected.mimeType,
    ext: detected.ext,
    sizeBytes: bytes.byteLength,
  }
}

export function buildLogoObjectKey(
  organizationId: string,
  uuid: string,
  ext: LogoExtension,
): string {
  if (!SAFE_ORG_ID_RE.test(organizationId)) {
    throw new Error('Invalid organizationId for logo storage key.')
  }
  if (!UUID_RE.test(uuid)) {
    throw new Error('Invalid UUID for logo storage key.')
  }
  return `orgs/${organizationId}/logo-${uuid.toLowerCase()}.${ext}`
}

export function buildLocalLogoUrl(organizationId: string, filename: string): string {
  if (!SAFE_ORG_ID_RE.test(organizationId) || !LOGO_FILENAME_RE.test(filename)) {
    throw new Error('Invalid local logo path segment.')
  }
  return `${LOCAL_LOGO_PUBLIC_PREFIX}/${organizationId}/${filename}`
}

export function mimeTypeForLogoFilename(filename: string): LogoMimeType | null {
  const match = LOGO_FILENAME_RE.exec(filename)
  if (!match?.[1]) return null
  const ext = match[1].toLowerCase() as LogoExtension
  return LOGO_EXT_TO_MIME[ext] ?? null
}

function isAllowedRemoteLogoHost(hostname: string, allowedOrigins?: readonly string[]): boolean {
  const lower = hostname.toLowerCase()
  if (allowedOrigins && allowedOrigins.length > 0) {
    return allowedOrigins.some((origin) => {
      try {
        return new URL(origin).hostname.toLowerCase() === lower
      } catch {
        return false
      }
    })
  }
  return lower.endsWith(VERCEL_BLOB_HOST_SUFFIX)
}

/**
 * Extracts a tenant-scoped managed logo key (`orgs/<orgId>/logo-<uuid>.<ext>`)
 * from a stored URL, or returns null when the URL does not belong to this tenant
 * or trusted storage origin.
 */
export function extractManagedLogoKeyFromUrl(
  rawUrl: string | null | undefined,
  organizationId: string,
  options?: { allowedOrigins?: readonly string[]; allowRelativeLocal?: boolean },
): string | null {
  if (!rawUrl || !SAFE_ORG_ID_RE.test(organizationId)) return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  const localPrefix = `${LOCAL_LOGO_PUBLIC_PREFIX}/${organizationId}/`
  if (trimmed.startsWith('/')) {
    if (!options?.allowRelativeLocal || !trimmed.startsWith(localPrefix)) return null
    const filename = trimmed.slice(localPrefix.length)
    if (!LOGO_FILENAME_RE.test(filename)) return null
    return `orgs/${organizationId}/${filename}`
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== 'https:') return null
  if (!isAllowedRemoteLogoHost(parsed.hostname, options?.allowedOrigins)) return null
  if (parsed.search || parsed.hash) return null

  const expectedPrefix = `/orgs/${organizationId}/`
  if (!parsed.pathname.startsWith(expectedPrefix)) return null
  const filename = parsed.pathname.slice(expectedPrefix.length)
  if (!LOGO_FILENAME_RE.test(filename)) return null

  return `orgs/${organizationId}/${filename}`
}

/**
 * Validates whether a stored `organization.logo` URL is safe to render in `<img src>`.
 * Permits HTTPS URLs on trusted storage hosts or local dev relative logo routes.
 */
export function isSafeLogoRenderUrl(
  rawUrl: string | null | undefined,
  options?: { allowedOrigins?: readonly string[] },
): boolean {
  if (!rawUrl) return false
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.length > 2048) return false

  if (trimmed.startsWith(`${LOCAL_LOGO_PUBLIC_PREFIX}/`)) {
    const rest = trimmed.slice(LOCAL_LOGO_PUBLIC_PREFIX.length + 1)
    const parts = rest.split('/')
    return (
      parts.length === 2 &&
      Boolean(parts[0] && SAFE_ORG_ID_RE.test(parts[0])) &&
      Boolean(parts[1] && LOGO_FILENAME_RE.test(parts[1]))
    )
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:') return false
  if (parsed.search || parsed.hash) return false
  if (!isAllowedRemoteLogoHost(parsed.hostname, options?.allowedOrigins)) return false

  const match = /^\/orgs\/([^/]+)\/([^/]+)$/.exec(parsed.pathname)
  if (!match?.[1] || !match[2]) return false
  return SAFE_ORG_ID_RE.test(match[1]) && LOGO_FILENAME_RE.test(match[2])
}
