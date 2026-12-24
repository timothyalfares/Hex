import type { RateLimitPort, RateLimitResult } from '@hex/core/ports'

export interface InMemoryRateLimitConfig {
  nowMs?: () => number
  maxEntries?: number
  maxQuotaEntries?: number
}

interface BucketEntry {
  count: number
  resetAtMs: number
}

const DEFAULT_MAX_ENTRIES = 10_000
const IP_BUCKET_PREFIXES = ['auth:', 'portal:']

function isIpScopedKey(key: string): boolean {
  return IP_BUCKET_PREFIXES.some((prefix) => key.startsWith(prefix))
}

export class InMemoryRateLimitAdapter implements RateLimitPort {
  private readonly nowMs: () => number
  private readonly maxEntries: number
  private readonly maxQuotaEntries: number
  // Partition high-cardinality IP keys away from org/email/billing quota buckets so
  // spoofed or distributed IP floods can never evict long-window anti-abuse limits.
  private readonly ipBuckets = new Map<string, BucketEntry>()
  private readonly quotaBuckets = new Map<string, BucketEntry>()

  constructor(config: InMemoryRateLimitConfig = {}) {
    this.nowMs = config.nowMs ?? Date.now
    this.maxEntries = config.maxEntries ?? DEFAULT_MAX_ENTRIES
    this.maxQuotaEntries = config.maxQuotaEntries ?? DEFAULT_MAX_ENTRIES
  }

  async check(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const windowMs = windowSeconds * 1000
    const now = this.nowMs()
    const windowIndex = Math.floor(now / windowMs)
    const resetAtMs = (windowIndex + 1) * windowMs
    const bucketKey = `${key}:${windowIndex}`
    const isIpKey = isIpScopedKey(key)
    const map = isIpKey ? this.ipBuckets : this.quotaBuckets
    const cap = isIpKey ? this.maxEntries : this.maxQuotaEntries

    if (map.size >= cap && !map.has(bucketKey)) {
      this.pruneExpired(map, now)
      if (map.size >= cap) {
        const oldestKey = map.keys().next().value
        if (oldestKey !== undefined) {
          map.delete(oldestKey)
        }
      }
    }

    const existing = map.get(bucketKey)
    const count = existing ? existing.count + 1 : 1
    map.set(bucketKey, { count, resetAtMs })

    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAtMs,
    }
  }

  private pruneExpired(map: Map<string, BucketEntry>, now: number): void {
    for (const [k, entry] of map) {
      if (entry.resetAtMs <= now) {
        map.delete(k)
      }
    }
  }
}
