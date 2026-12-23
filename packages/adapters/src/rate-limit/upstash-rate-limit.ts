import type { RateLimitPort, RateLimitResult } from '@hex/core/ports'

export interface UpstashRateLimitConfig {
  restUrl: string
  restToken: string
  prefix?: string
  fetchFn?: typeof fetch
  nowMs?: () => number
}

export class UpstashRateLimitAdapter implements RateLimitPort {
  private readonly restUrl: string
  private readonly restToken: string
  private readonly prefix: string
  private readonly fetchFn: typeof fetch
  private readonly nowMs: () => number

  constructor(config: UpstashRateLimitConfig) {
    this.restUrl = config.restUrl.replace(/\/+$/, '')
    this.restToken = config.restToken
    this.prefix = config.prefix ?? 'hex:rl'
    this.fetchFn = config.fetchFn ?? fetch
    this.nowMs = config.nowMs ?? Date.now
  }

  async check(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const windowMs = windowSeconds * 1000
    const now = this.nowMs()
    const windowIndex = Math.floor(now / windowMs)
    const resetAtMs = (windowIndex + 1) * windowMs
    const bucketKey = `${this.prefix}:${key}:${windowIndex}`

    const res = await this.fetchFn(`${this.restUrl}/pipeline`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.restToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', bucketKey],
        ['EXPIRE', bucketKey, windowSeconds, 'NX'],
      ]),
      signal: AbortSignal.timeout(5_000),
    })

    if (!res.ok) {
      throw new Error(`Upstash rate-limit request failed (${res.status}).`)
    }

    const body = (await res.json().catch(() => null)) as Array<{ result?: unknown }> | null
    const rawCount = body?.[0]?.result
    if (typeof rawCount !== 'number' || !Number.isFinite(rawCount)) {
      throw new Error('Upstash rate-limit response did not include a valid counter.')
    }

    return {
      allowed: rawCount <= limit,
      remaining: Math.max(0, limit - rawCount),
      resetAtMs,
    }
  }
}
