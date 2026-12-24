import { describe, expect, it, vi } from 'vitest'
import { InMemoryRateLimitAdapter, ResendEmailAdapter, UpstashRateLimitAdapter } from '../index'

describe('ResendEmailAdapter', () => {
  it('sends email via Resend REST API with normalized recipients and returns messageId', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 're_msg_123' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )

    const adapter = new ResendEmailAdapter({
      apiKey: 're_secret_key',
      defaultFrom: 'Hex <noreply@hex.local>',
      fetchFn,
    })

    const result = await adapter.sendEmail({
      to: 'jane@acme.test',
      subject: 'Invoice INV-0001',
      html: '<p>Hi</p>',
      text: 'Hi',
      replyTo: 'studio@acme.test',
    })

    expect(result).toEqual({ messageId: 're_msg_123' })
    const [url, init] = fetchFn.mock.calls[0] ?? []
    expect(url).toBe('https://api.resend.com/emails')
    const headers = init?.headers as Record<string, string>
    expect(headers.authorization).toBe('Bearer re_secret_key')
    expect(JSON.parse(String(init?.body))).toEqual({
      from: 'Hex <noreply@hex.local>',
      to: ['jane@acme.test'],
      subject: 'Invoice INV-0001',
      html: '<p>Hi</p>',
      text: 'Hi',
      reply_to: 'studio@acme.test',
    })
  })

  it('throws a safe error on non-2xx responses without leaking the API key', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Domain not verified' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      }),
    )

    const adapter = new ResendEmailAdapter({
      apiKey: 're_super_secret',
      defaultFrom: 'Hex <noreply@hex.local>',
      fetchFn,
    })

    await expect(
      adapter.sendEmail({ to: 'a@b.test', subject: 'Hi', html: '<p>Hi</p>' }),
    ).rejects.toThrow('Domain not verified')
  })
})

describe('InMemoryRateLimitAdapter', () => {
  it('allows requests up to limit, blocks excess, and resets on the next window', async () => {
    let now = 1_700_000_000_000
    const limiter = new InMemoryRateLimitAdapter({ nowMs: () => now })

    expect((await limiter.check('portal:1.2.3.4', 2, 60)).allowed).toBe(true)
    const second = await limiter.check('portal:1.2.3.4', 2, 60)
    expect(second.allowed).toBe(true)
    expect(second.remaining).toBe(0)

    const third = await limiter.check('portal:1.2.3.4', 2, 60)
    expect(third.allowed).toBe(false)
    expect(third.remaining).toBe(0)

    now += 60_000
    const nextWindow = await limiter.check('portal:1.2.3.4', 2, 60)
    expect(nextWindow.allowed).toBe(true)
    expect(nextWindow.remaining).toBe(1)
  })

  it('prevents high-cardinality IP floods from evicting org quota buckets', async () => {
    const limiter = new InMemoryRateLimitAdapter({ maxEntries: 3, maxQuotaEntries: 10 })

    // Consume the org's 1-email trial quota.
    expect((await limiter.check('email:org:org_1:trial', 1, 86_400)).allowed).toBe(true)
    expect((await limiter.check('email:org:org_1:trial', 1, 86_400)).allowed).toBe(false)

    // Flood well past maxEntries with unique IP keys.
    for (let i = 0; i < 10; i += 1) {
      await limiter.check(`auth:198.51.100.${i}`, 15, 60)
      await limiter.check(`portal:get:203.0.113.${i}`, 60, 60)
    }

    // Org quota bucket must remain intact and blocked.
    expect((await limiter.check('email:org:org_1:trial', 1, 86_400)).allowed).toBe(false)
  })
})

describe('UpstashRateLimitAdapter', () => {
  it('pipelines INCR and EXPIRE NX via REST API and parses allowed/denied results', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ result: 1 }, { result: 1 }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ result: 3 }, { result: 0 }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(new Response('unauthorized', { status: 401 }))

    const limiter = new UpstashRateLimitAdapter({
      restUrl: 'https://example.upstash.io/',
      restToken: 'upstash_secret',
      fetchFn,
      nowMs: () => 120_000,
    })

    const first = await limiter.check('auth:1.2.3.4', 2, 60)
    expect(first).toEqual({ allowed: true, remaining: 1, resetAtMs: 180_000 })
    const [url, init] = fetchFn.mock.calls[0] ?? []
    expect(url).toBe('https://example.upstash.io/pipeline')
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer upstash_secret')
    expect(JSON.parse(String(init?.body))).toEqual([
      ['INCR', 'hex:rl:auth:1.2.3.4:2'],
      ['EXPIRE', 'hex:rl:auth:1.2.3.4:2', 60, 'NX'],
    ])

    const denied = await limiter.check('auth:1.2.3.4', 2, 60)
    expect(denied).toEqual({ allowed: false, remaining: 0, resetAtMs: 180_000 })

    await expect(limiter.check('auth:1.2.3.4', 2, 60)).rejects.toThrow(
      'Upstash rate-limit request failed (401).',
    )
  })
})
