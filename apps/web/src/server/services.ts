import {
  ConsoleEmailAdapter,
  InMemoryRateLimitAdapter,
  LocalStorageAdapter,
  ResendEmailAdapter,
  SmtpEmailAdapter,
  UpstashRateLimitAdapter,
  VercelBlobStorageAdapter,
} from '@hex/adapters'
import type {
  EmailPort,
  RateLimitPort,
  RateLimitResult,
  SendEmailInput,
  StoragePort,
} from '@hex/core/ports'
import { after } from 'next/server'

export const PORTAL_GET_RATE_LIMIT = { limit: 60, windowSeconds: 60 } as const
export const PORTAL_POST_RATE_LIMIT = { limit: 20, windowSeconds: 60 } as const
export const AUTH_GET_RATE_LIMIT = { limit: 60, windowSeconds: 60 } as const
export const AUTH_POST_RATE_LIMIT = { limit: 15, windowSeconds: 60 } as const

let inMemoryRateLimiter: InMemoryRateLimitAdapter | null = null

export function resetRateLimitSingletonForTests(): void {
  inMemoryRateLimiter = null
}

export type StorageDriver = 'vercel-blob' | 'local'

export function getStorageDriver(): StorageDriver {
  const configured = process.env.STORAGE_DRIVER?.trim().toLowerCase()
  if (configured === 'vercel-blob') return 'vercel-blob'
  if (configured === 'local') return 'local'
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim()) {
    return 'vercel-blob'
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'STORAGE_DRIVER=vercel-blob (with BLOB_READ_WRITE_TOKEN or connected Vercel Blob OIDC) is required in production.',
    )
  }
  return 'local'
}

export function getStoragePort(): StoragePort {
  const driver = getStorageDriver()
  if (driver === 'vercel-blob') {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim() || undefined
    return new VercelBlobStorageAdapter({ token })
  }
  const baseDir = process.env.LOCAL_STORAGE_DIR?.trim() || '.hex-storage'
  return new LocalStorageAdapter(baseDir)
}

export function getEmailPort(): EmailPort {
  const driver = process.env.EMAIL_DRIVER?.trim().toLowerCase()
  const defaultFrom = process.env.EMAIL_FROM?.trim() || 'Hex <noreply@hex.local>'

  if (driver === 'resend') {
    const apiKey = process.env.RESEND_API_KEY?.trim()
    if (apiKey) {
      return new ResendEmailAdapter({ apiKey, defaultFrom })
    }
    if (process.env.NODE_ENV === 'production') {
      throw new Error('RESEND_API_KEY is required in production when EMAIL_DRIVER=resend.')
    }
  }

  if (driver === 'smtp') {
    const host = process.env.SMTP_HOST?.trim() || 'localhost'
    const rawPort = Number(process.env.SMTP_PORT)
    const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 1025
    const secure = process.env.SMTP_SECURE === 'true'
    const user = process.env.SMTP_USER?.trim()
    const pass = process.env.SMTP_PASS?.trim()
    return new SmtpEmailAdapter({
      host,
      port,
      secure,
      defaultFrom,
      ...(user && pass ? { auth: { user, pass } } : {}),
    })
  }

  return new ConsoleEmailAdapter()
}

export function getRateLimitPort(): RateLimitPort {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim()
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim()
  if (restUrl && restToken) {
    return new UpstashRateLimitAdapter({ restUrl, restToken })
  }
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_IN_MEMORY_RATE_LIMIT !== 'true') {
    throw new Error(
      'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in production (or set ALLOW_IN_MEMORY_RATE_LIMIT=true for single-instance hosting).',
    )
  }
  inMemoryRateLimiter ??= new InMemoryRateLimitAdapter()
  return inMemoryRateLimiter
}

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/
const IPV6_CHARS_RE = /^[0-9a-fA-F:.]+$/
const TRUSTED_IP_HEADERS = new Set([
  'cf-connecting-ip',
  'x-vercel-forwarded-for',
  'x-forwarded-for',
  'x-real-ip',
])

function normalizeClientIp(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 45) return null
  if (IPV4_RE.test(trimmed)) {
    const octets = trimmed.split('.').map(Number)
    if (octets.every((n) => n >= 0 && n <= 255)) {
      return trimmed
    }
    return null
  }
  if (trimmed.includes(':') && IPV6_CHARS_RE.test(trimmed)) {
    return trimmed.toLowerCase()
  }
  return null
}

function extractFromXForwardedFor(headers: Headers): string | null {
  const forwarded = headers.get('x-forwarded-for')
  if (!forwarded) return null
  const hops = forwarded
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  if (hops.length === 0) return null

  const rawProxyHops = Number(process.env.TRUSTED_PROXY_HOPS)
  const trustedHops = Number.isInteger(rawProxyHops) && rawProxyHops > 0 ? rawProxyHops : 1
  // Always index from the right (proxy-appended hops), never trusting leftmost client input.
  return normalizeClientIp(hops[Math.max(0, hops.length - trustedHops)])
}

export function extractClientIp(headers: Headers): string {
  const configuredHeader = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase()
  if (configuredHeader) {
    if (!TRUSTED_IP_HEADERS.has(configuredHeader)) {
      return 'unknown'
    }
    if (configuredHeader === 'x-forwarded-for') {
      return extractFromXForwardedFor(headers) ?? 'unknown'
    }
    if (configuredHeader === 'x-vercel-forwarded-for') {
      return normalizeClientIp(headers.get('x-vercel-forwarded-for')?.split(',')[0]) ?? 'unknown'
    }
    return normalizeClientIp(headers.get(configuredHeader)) ?? 'unknown'
  }

  // Without explicit TRUSTED_IP_HEADER, never trust spoofable cf-connecting-ip unconditionally.
  if (process.env.VERCEL === '1') {
    const vercelIp = normalizeClientIp(headers.get('x-vercel-forwarded-for')?.split(',')[0])
    if (vercelIp) return vercelIp
  }

  const xffIp = extractFromXForwardedFor(headers)
  if (xffIp) return xffIp

  const realIp = normalizeClientIp(headers.get('x-real-ip'))
  if (realIp) return realIp

  return 'unknown'
}

export function computeRetryAfterSeconds(resetAtMs: number, nowMs = Date.now()): number {
  return Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000))
}

export async function checkRateLimitSafe(
  limiter: RateLimitPort,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  try {
    return await limiter.check(key, limit, windowSeconds)
  } catch {
    console.error('[hex:rate-limit:error]', { status: 'fail_open' })
    return {
      allowed: true,
      remaining: limit,
      resetAtMs: Date.now() + windowSeconds * 1000,
    }
  }
}

async function createAuthRateLimitResponse(
  request: Request,
  limiter: RateLimitPort,
  keyPrefix: string,
  policy: { limit: number; windowSeconds: number },
): Promise<Response | null> {
  const ip = extractClientIp(request.headers)
  const result = await checkRateLimitSafe(
    limiter,
    `${keyPrefix}:${ip}`,
    policy.limit,
    policy.windowSeconds,
  )
  if (result.allowed) {
    return null
  }
  const retryAfter = computeRetryAfterSeconds(result.resetAtMs)
  return Response.json(
    {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please try again shortly.',
      },
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(retryAfter),
      },
    },
  )
}

export async function createAuthGetRateLimitResponse(
  request: Request,
  limiter: RateLimitPort,
): Promise<Response | null> {
  return createAuthRateLimitResponse(request, limiter, 'auth:get', AUTH_GET_RATE_LIMIT)
}

export async function createAuthPostRateLimitResponse(
  request: Request,
  limiter: RateLimitPort,
): Promise<Response | null> {
  return createAuthRateLimitResponse(request, limiter, 'auth', AUTH_POST_RATE_LIMIT)
}

export function isBillingConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY?.trim() &&
      process.env.STRIPE_STUDIO_PRICE_ID?.trim() &&
      process.env.STRIPE_BILLING_WEBHOOK_SECRET?.trim(),
  )
}

export function isPaymentsConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_WEBHOOK_SECRET?.trim())
}

export function getAppBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.BETTER_AUTH_URL?.trim()
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('NEXT_PUBLIC_APP_URL or BETTER_AUTH_URL is required in production.')
    }
    return 'http://localhost:3000'
  }
  const normalized = raw.replace(/\/+$/, '')
  if (process.env.NODE_ENV === 'production' && !normalized.startsWith('https://')) {
    throw new Error('NEXT_PUBLIC_APP_URL / BETTER_AUTH_URL must use HTTPS in production.')
  }
  return normalized
}

/**
 * Schedules non-blocking post-response work via Next.js `after()`.
 * Falls back to inline execution outside a Next.js request scope (e.g., Vitest tests).
 */
export function runAfterResponse(task: () => Promise<void>): Promise<void> {
  try {
    after(task)
    return Promise.resolve()
  } catch {
    return task()
  }
}

export async function runNotificationBestEffort(
  eventName: string,
  fn: () => Promise<void>,
): Promise<void> {
  try {
    await fn()
  } catch {
    console.error('[hex:email:error]', { event: eventName, status: 'failed' })
  }
}

export async function sendEmailBestEffort(
  emailPort: EmailPort,
  input: SendEmailInput,
  eventName: string,
): Promise<void> {
  await runNotificationBestEffort(eventName, async () => {
    await emailPort.sendEmail(input)
  })
}
