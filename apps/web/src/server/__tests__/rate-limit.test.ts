import { InMemoryRateLimitAdapter } from '@hex/adapters'
import type { EmailPort, RateLimitPort } from '@hex/core/ports'
import type { PortalRepository } from '@hex/db'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import { PORTAL_SECURITY_HEADERS } from '../routes/public-portal'
import {
  AUTH_POST_RATE_LIMIT,
  PORTAL_GET_RATE_LIMIT,
  PORTAL_POST_RATE_LIMIT,
  checkRateLimitSafe,
  createAuthPostRateLimitResponse,
  extractClientIp,
  sendEmailBestEffort,
} from '../services'

const VALID_TOKEN = 'a'.repeat(43)

function makePortalRepoStub(): PortalRepository {
  return {
    getByToken: vi.fn().mockResolvedValue(null),
    signOffMilestone: vi.fn(),
    requestMilestoneChanges: vi.fn(),
    approveChangeOrder: vi.fn(),
    declineChangeOrder: vi.fn(),
    getInvoiceDetail: vi.fn(),
    getCheckoutTarget: vi.fn(),
    settleStripeWebhookPayment: vi.fn(),
  } as unknown as PortalRepository
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('extractClientIp', () => {
  it('prefers the first trimmed hop of x-forwarded-for', () => {
    const headers = new Headers({
      'x-forwarded-for': ' 203.0.113.10 , 10.0.0.1',
      'x-real-ip': '198.51.100.5',
    })
    expect(extractClientIp(headers)).toBe('203.0.113.10')
  })

  it('falls back to x-real-ip when x-forwarded-for is absent or blank', () => {
    const headers = new Headers({
      'x-forwarded-for': '   ',
      'x-real-ip': ' 198.51.100.5 ',
    })
    expect(extractClientIp(headers)).toBe('198.51.100.5')
  })

  it('falls back to unknown when no client IP headers are present', () => {
    expect(extractClientIp(new Headers())).toBe('unknown')
  })

  it('prefers cf-connecting-ip and x-vercel-forwarded-for and rejects malformed values', () => {
    expect(
      extractClientIp(
        new Headers({
          'cf-connecting-ip': '198.51.100.77',
          'x-forwarded-for': '203.0.113.10',
        }),
      ),
    ).toBe('198.51.100.77')

    expect(
      extractClientIp(
        new Headers({
          'x-vercel-forwarded-for': '2001:db8::1, 10.0.0.1',
          'x-forwarded-for': '203.0.113.10',
        }),
      ),
    ).toBe('2001:db8::1')

    expect(
      extractClientIp(
        new Headers({
          'x-forwarded-for': 'not-an-ip;rm -rf /',
        }),
      ),
    ).toBe('unknown')
  })
})

describe('portal rate-limit middleware', () => {
  it('returns 429 RATE_LIMITED with Retry-After and all 6 security headers on GET denial', async () => {
    const resetAtMs = Date.now() + 12_500
    const check = vi.fn().mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetAtMs,
    })
    const limiter: RateLimitPort = { check }

    const app = createApiApp({
      portalRepo: () => makePortalRepoStub(),
      rateLimitPort: () => limiter,
      trustedOrigins: ['http://localhost:3000'],
    })

    const res = await app.request(`/api/public/portal/${VALID_TOKEN}`, {
      method: 'GET',
      headers: {
        'x-forwarded-for': '203.0.113.42, 10.0.0.2',
      },
    })

    expect(check).toHaveBeenCalledWith(
      'portal:get:203.0.113.42',
      PORTAL_GET_RATE_LIMIT.limit,
      PORTAL_GET_RATE_LIMIT.windowSeconds,
    )
    expect(res.status).toBe(429)
    const retryAfter = Number(res.headers.get('Retry-After'))
    expect(retryAfter).toBeGreaterThanOrEqual(1)
    for (const [name, value] of PORTAL_SECURITY_HEADERS) {
      expect(res.headers.get(name)).toBe(value)
    }
    expect(await res.json()).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please try again shortly.',
      },
    })
  })

  it('uses portal:post:<ip> policy and emits security headers on POST denial', async () => {
    const check = vi.fn().mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetAtMs: Date.now() + 5_000,
    })
    const app = createApiApp({
      portalRepo: () => makePortalRepoStub(),
      rateLimitPort: () => ({ check }),
      trustedOrigins: ['http://localhost:3000'],
    })

    const res = await app.request(
      `/api/public/portal/${VALID_TOKEN}/milestones/00000000-0000-4000-8000-000000000001/sign-off`,
      {
        method: 'POST',
        headers: {
          'x-real-ip': '198.51.100.9',
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({}),
      },
    )

    expect(check).toHaveBeenCalledWith(
      'portal:post:198.51.100.9',
      PORTAL_POST_RATE_LIMIT.limit,
      PORTAL_POST_RATE_LIMIT.windowSeconds,
    )
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
    for (const [name, value] of PORTAL_SECURITY_HEADERS) {
      expect(res.headers.get(name)).toBe(value)
    }
    expect(await res.json()).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please try again shortly.',
      },
    })
  })

  it('allows requests under the limit using InMemoryRateLimitAdapter', async () => {
    const limiter = new InMemoryRateLimitAdapter()
    const app = createApiApp({
      portalRepo: () => makePortalRepoStub(),
      rateLimitPort: () => limiter,
      trustedOrigins: ['http://localhost:3000'],
    })

    const res = await app.request(`/api/public/portal/${VALID_TOKEN}`, {
      method: 'GET',
      headers: { 'x-real-ip': '192.0.2.1' },
    })
    expect(res.status).toBe(404)
  })
})

describe('checkRateLimitSafe', () => {
  it('fails open without logging keys or secrets when the limiter throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const limiter: RateLimitPort = {
      check: vi.fn().mockRejectedValue(new Error('redis down token-secret')),
    }

    const result = await checkRateLimitSafe(limiter, 'portal:get:203.0.113.7', 60, 60)

    expect(result.allowed).toBe(true)
    expect(result.remaining).toBe(60)
    expect(errorSpy).toHaveBeenCalledWith('[hex:rate-limit:error]', { status: 'fail_open' })
  })
})

describe('createAuthPostRateLimitResponse', () => {
  it('returns null when allowed and 429 RATE_LIMITED with Retry-After when denied', async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce({ allowed: true, remaining: 14, resetAtMs: Date.now() + 60_000 })
      .mockResolvedValueOnce({ allowed: false, remaining: 0, resetAtMs: Date.now() + 30_000 })
    const limiter: RateLimitPort = { check }

    const req = new Request('http://localhost:3000/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.55' },
    })

    expect(await createAuthPostRateLimitResponse(req, limiter)).toBeNull()
    expect(check).toHaveBeenCalledWith(
      'auth:203.0.113.55',
      AUTH_POST_RATE_LIMIT.limit,
      AUTH_POST_RATE_LIMIT.windowSeconds,
    )

    const denied = await createAuthPostRateLimitResponse(req, limiter)
    expect(denied).not.toBeNull()
    expect(denied?.status).toBe(429)
    expect(Number(denied?.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
    expect(await denied?.json()).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please try again shortly.',
      },
    })
  })
})

describe('sendEmailBestEffort', () => {
  it('swallows provider errors and logs only event name and failed status', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const emailPort: EmailPort = {
      sendEmail: vi.fn().mockRejectedValue(new Error('Resend 500 secret-key')),
    }

    await expect(
      sendEmailBestEffort(
        emailPort,
        {
          to: 'client@example.com',
          subject: 'Invoice HEX-0001',
          html: '<p>Secret portal token</p>',
          text: 'Secret portal token',
        },
        'invoice.issued',
      ),
    ).resolves.toBeUndefined()

    expect(errorSpy).toHaveBeenCalledWith('[hex:email:error]', {
      event: 'invoice.issued',
      status: 'failed',
    })
  })
})
