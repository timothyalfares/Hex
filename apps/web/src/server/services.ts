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

export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) {
    const firstHop = forwarded.split(',')[0]?.trim()
    if (firstHop) {
      return firstHop
    }
  }
  const realIp = headers.get('x-real-ip')?.trim()
  if (realIp) {
    return realIp
  }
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
