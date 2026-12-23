import type { RateLimitPort, RateLimitResult } from '@hex/core/ports'

export interface InMemoryRateLimitConfig {
  nowMs?: () => number
  maxEntries?: number
}

interface BucketEntry {
  count: number
  resetAtMs: number
}

const DEFAULT_MAX_ENTRIES = 10_000

export class InMemoryRateLimitAdapter implements RateLimitPort {
  private readonly nowMs: () => number
  private readonly maxEntries: number
  private readonly buckets = new Map<string, BucketEntry>()

  constructor(config: InMemoryRateLimitConfig = {}) {
    this.nowMs = config.nowMs ?? Date.now
    this.maxEntries = config.maxEntries ?? DEFAULT_MAX_ENTRIES
  }

  async check(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const windowMs = windowSeconds * 1000
    const now = this.nowMs()
    const windowIndex = Math.floor(now / windowMs)
    const resetAtMs = (windowIndex + 1) * windowMs
    const bucketKey = `${key}:${windowIndex}`

    if (this.buckets.size >= this.maxEntries && !this.buckets.has(bucketKey)) {
      this.pruneExpired(now)
      if (this.buckets.size >= this.maxEntries) {
        const oldestKey = this.buckets.keys().next().value
        if (oldestKey !== undefined) {
          this.buckets.delete(oldestKey)
        }
      }
    }

    const existing = this.buckets.get(bucketKey)
    const count = existing ? existing.count + 1 : 1
    this.buckets.set(bucketKey, { count, resetAtMs })

    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAtMs,
    }
  }

  private pruneExpired(now: number): void {
    for (const [k, entry] of this.buckets) {
      if (entry.resetAtMs <= now) {
        this.buckets.delete(k)
      }
    }
  }
}
