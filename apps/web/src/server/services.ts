import {
  ConsoleEmailAdapter,
  InMemoryRateLimitAdapter,
  ResendEmailAdapter,
  SmtpEmailAdapter,
  UpstashRateLimitAdapter,
} from '@hex/adapters'
import type { EmailPort, RateLimitPort, RateLimitResult, SendEmailInput } from '@hex/core/ports'

export const PORTAL_GET_RATE_LIMIT = { limit: 60, windowSeconds: 60 } as const
export const PORTAL_POST_RATE_LIMIT = { limit: 20, windowSeconds: 60 } as const
export const AUTH_POST_RATE_LIMIT = { limit: 15, windowSeconds: 60 } as const

let inMemoryRateLimiter: InMemoryRateLimitAdapter | null = null

export function resetRateLimitSingletonForTests(): void {
  inMemoryRateLimiter = null
}

export function getEmailPort(): EmailPort {
  const driver = process.env.EMAIL_DRIVER?.trim().toLowerCase()
  const defaultFrom = process.env.EMAIL_FROM?.trim() || 'Hex <noreply@hex.local>'

  if (driver === 'resend') {
    const apiKey = process.env.RESEND_API_KEY?.trim()
    if (apiKey) {
      return new ResendEmailAdapter({ apiKey, defaultFrom })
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
  inMemoryRateLimiter ??= new InMemoryRateLimitAdapter()
  return inMemoryRateLimiter
}

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/
const IPV6_CHARS_RE = /^[0-9a-fA-F:.]+$/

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

export function extractClientIp(headers: Headers): string {
  const cfIp = normalizeClientIp(headers.get('cf-connecting-ip'))
  if (cfIp) return cfIp

  const vercelIp = normalizeClientIp(headers.get('x-vercel-forwarded-for')?.split(',')[0])
  if (vercelIp) return vercelIp

  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) {
    const hops = forwarded
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    if (hops.length > 0) {
      const rawProxyHops = Number(process.env.TRUSTED_PROXY_HOPS)
      const index =
        Number.isInteger(rawProxyHops) && rawProxyHops > 0
          ? Math.max(0, hops.length - rawProxyHops)
          : 0
      const candidate = normalizeClientIp(hops[index])
      if (candidate) return candidate
    }
  }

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

export async function createAuthPostRateLimitResponse(
  request: Request,
  limiter: RateLimitPort,
): Promise<Response | null> {
  const ip = extractClientIp(request.headers)
  const result = await checkRateLimitSafe(
    limiter,
    `auth:${ip}`,
    AUTH_POST_RATE_LIMIT.limit,
    AUTH_POST_RATE_LIMIT.windowSeconds,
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

export function getAppBaseUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.BETTER_AUTH_URL?.trim() ||
    'http://localhost:3000'
  return raw.replace(/\/+$/, '')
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
