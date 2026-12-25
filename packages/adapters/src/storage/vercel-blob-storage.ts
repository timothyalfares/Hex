import type { PutObjectInput, StoragePort, StoredObject } from '@hex/core/ports'
import { BlobNotFoundError, del, get, head, put } from '@vercel/blob'
import { PathTraversalError } from './local-storage'

export interface VercelBlobClient {
  put: typeof put
  get: typeof get
  del: typeof del
  head: typeof head
}

export interface VercelBlobStorageConfig {
  /** Optional read-write token (`BLOB_READ_WRITE_TOKEN`). Omit on Vercel to use OIDC auth. */
  token?: string
  /** Optional public base origin (e.g. `https://store.public.blob.vercel-storage.com`). */
  publicBaseUrl?: string
  /** Cache-Control max-age in seconds. Defaults to 1 year (safe for UUID-versioned keys). */
  cacheControlMaxAge?: number
  /** Injectable SDK client for offline unit testing. */
  client?: VercelBlobClient
}

const DEFAULT_CACHE_CONTROL_MAX_AGE = 31_536_000

const DEFAULT_CLIENT: VercelBlobClient = {
  put,
  get,
  del,
  head,
}

function assertSafeObjectKey(key: string): string {
  if (
    !key ||
    key.startsWith('/') ||
    key.includes('\0') ||
    key.includes('\\') ||
    key.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    throw new PathTraversalError(key)
  }
  return key
}

export class VercelBlobStorageAdapter implements StoragePort {
  private readonly token?: string
  private readonly publicBaseUrl?: string
  private readonly cacheControlMaxAge: number
  private readonly client: VercelBlobClient

  constructor(config: VercelBlobStorageConfig = {}) {
    this.token = config.token
    this.publicBaseUrl = config.publicBaseUrl?.replace(/\/+$/, '')
    this.cacheControlMaxAge = config.cacheControlMaxAge ?? DEFAULT_CACHE_CONTROL_MAX_AGE
    this.client = config.client ?? DEFAULT_CLIENT
  }

  private authOptions(): { token?: string } {
    return this.token ? { token: this.token } : {}
  }

  async putObject(input: PutObjectInput): Promise<{ key: string; url: string }> {
    const key = assertSafeObjectKey(input.key)
    const blob = await this.client.put(key, Buffer.from(input.body), {
      access: 'public',
      addRandomSuffix: false,
      contentType: input.contentType,
      cacheControlMaxAge: this.cacheControlMaxAge,
      ...this.authOptions(),
    })
    return { key, url: blob.url }
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const safeKey = assertSafeObjectKey(key)
    const result = await this.client.get(safeKey, {
      access: 'public',
      ...this.authOptions(),
    })
    if (!result || result.statusCode !== 200 || !result.stream) {
      return null
    }
    const bytes = new Uint8Array(await new Response(result.stream).arrayBuffer())
    return { key: safeKey, body: bytes }
  }

  async deleteObject(keyOrUrl: string): Promise<void> {
    const target = keyOrUrl.startsWith('https://') ? keyOrUrl : assertSafeObjectKey(keyOrUrl)
    try {
      await this.client.del(target, this.authOptions())
    } catch (error) {
      if (error instanceof BlobNotFoundError) {
        return
      }
      throw error
    }
  }

  async exists(key: string): Promise<boolean> {
    const safeKey = assertSafeObjectKey(key)
    try {
      await this.client.head(safeKey, this.authOptions())
      return true
    } catch (error) {
      if (error instanceof BlobNotFoundError) {
        return false
      }
      throw error
    }
  }

  getPublicUrl(key: string): string | null {
    const safeKey = assertSafeObjectKey(key)
    if (!this.publicBaseUrl) return null
    return `${this.publicBaseUrl}/${safeKey}`
  }
}
