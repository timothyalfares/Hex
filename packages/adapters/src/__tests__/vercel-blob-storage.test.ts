import { BlobNotFoundError } from '@vercel/blob'
import { describe, expect, it, vi } from 'vitest'
import { PathTraversalError } from '../storage/local-storage'
import { type VercelBlobClient, VercelBlobStorageAdapter } from '../storage/vercel-blob-storage'

function makeMockClient(overrides: Partial<VercelBlobClient> = {}): VercelBlobClient {
  return {
    put: vi.fn().mockResolvedValue({
      url: 'https://store.public.blob.vercel-storage.com/orgs/org-1/logo.png',
      downloadUrl: 'https://store.public.blob.vercel-storage.com/orgs/org-1/logo.png?download=1',
      pathname: 'orgs/org-1/logo.png',
      contentType: 'image/png',
      contentDisposition: 'inline',
      etag: '"etag-1"',
    }),
    get: vi.fn().mockResolvedValue({
      statusCode: 200,
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('png-bytes'))
          controller.close()
        },
      }),
      headers: new Headers(),
      blob: {
        url: 'https://store.public.blob.vercel-storage.com/orgs/org-1/logo.png',
        downloadUrl: 'https://store.public.blob.vercel-storage.com/orgs/org-1/logo.png?download=1',
        pathname: 'orgs/org-1/logo.png',
        contentType: 'image/png',
        contentDisposition: 'inline',
        cacheControl: 'public, max-age=31536000',
        size: 9,
        uploadedAt: new Date(),
        etag: '"etag-1"',
      },
    }),
    del: vi.fn().mockResolvedValue(undefined),
    head: vi.fn().mockResolvedValue({
      size: 9,
      uploadedAt: new Date(),
      pathname: 'orgs/org-1/logo.png',
      contentType: 'image/png',
      contentDisposition: 'inline',
      url: 'https://store.public.blob.vercel-storage.com/orgs/org-1/logo.png',
      downloadUrl: 'https://store.public.blob.vercel-storage.com/orgs/org-1/logo.png?download=1',
      cacheControl: 'public, max-age=31536000',
      etag: '"etag-1"',
    }),
    ...overrides,
  }
}

describe('VercelBlobStorageAdapter', () => {
  it('uploads public immutable objects and returns key + url', async () => {
    const client = makeMockClient()
    const storage = new VercelBlobStorageAdapter({
      token: 'vercel_blob_rw_test',
      publicBaseUrl: 'https://store.public.blob.vercel-storage.com/',
      client,
    })

    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const result = await storage.putObject({
      key: 'orgs/org-1/logo.png',
      body,
      contentType: 'image/png',
    })

    expect(result).toEqual({
      key: 'orgs/org-1/logo.png',
      url: 'https://store.public.blob.vercel-storage.com/orgs/org-1/logo.png',
    })
    expect(client.put).toHaveBeenCalledWith(
      'orgs/org-1/logo.png',
      expect.any(Buffer),
      expect.objectContaining({
        access: 'public',
        addRandomSuffix: false,
        contentType: 'image/png',
        cacheControlMaxAge: 31_536_000,
        token: 'vercel_blob_rw_test',
      }),
    )
    expect(storage.getPublicUrl('orgs/org-1/logo.png')).toBe(
      'https://store.public.blob.vercel-storage.com/orgs/org-1/logo.png',
    )
  })

  it('omits token option when using OIDC auth', async () => {
    const client = makeMockClient()
    const storage = new VercelBlobStorageAdapter({ client })

    await storage.putObject({
      key: 'orgs/org-1/logo.png',
      body: new Uint8Array([1, 2, 3]),
      contentType: 'image/png',
    })

    const putOptions = vi.mocked(client.put).mock.calls[0]?.[2]
    expect(putOptions).not.toHaveProperty('token')
    expect(storage.getPublicUrl('orgs/org-1/logo.png')).toBeNull()
  })

  it('reads objects, returns null when missing, and checks existence', async () => {
    const client = makeMockClient()
    const storage = new VercelBlobStorageAdapter({ client })

    const loaded = await storage.getObject('orgs/org-1/logo.png')
    expect(loaded).not.toBeNull()
    expect(new TextDecoder().decode(loaded?.body)).toBe('png-bytes')
    expect(await storage.exists('orgs/org-1/logo.png')).toBe(true)

    const missingClient = makeMockClient({
      get: vi.fn().mockResolvedValue(null),
      head: vi.fn().mockRejectedValue(new BlobNotFoundError()),
    })
    const missingStorage = new VercelBlobStorageAdapter({ client: missingClient })
    expect(await missingStorage.getObject('orgs/org-1/missing.png')).toBeNull()
    expect(await missingStorage.exists('orgs/org-1/missing.png')).toBe(false)
  })

  it('deletes by key or https URL and ignores BlobNotFoundError', async () => {
    const client = makeMockClient()
    const storage = new VercelBlobStorageAdapter({ client })

    await storage.deleteObject('orgs/org-1/logo.png')
    expect(client.del).toHaveBeenCalledWith('orgs/org-1/logo.png', {})

    const url = 'https://store.public.blob.vercel-storage.com/orgs/org-1/logo.png'
    await storage.deleteObject(url)
    expect(client.del).toHaveBeenCalledWith(url, {})

    const missingClient = makeMockClient({
      del: vi.fn().mockRejectedValue(new BlobNotFoundError()),
    })
    const missingStorage = new VercelBlobStorageAdapter({ client: missingClient })
    await expect(missingStorage.deleteObject(url)).resolves.toBeUndefined()
  })

  it('rejects path traversal and unsafe keys', async () => {
    const client = makeMockClient()
    const storage = new VercelBlobStorageAdapter({ client })
    const body = new Uint8Array([1])

    await expect(
      storage.putObject({ key: '../escape.png', body, contentType: 'image/png' }),
    ).rejects.toThrow(PathTraversalError)
    await expect(storage.getObject('/abs/logo.png')).rejects.toThrow(PathTraversalError)
    await expect(storage.exists('orgs//logo.png')).rejects.toThrow(PathTraversalError)
    await expect(storage.deleteObject('orgs\\bad.png')).rejects.toThrow(PathTraversalError)
    expect(() => storage.getPublicUrl('orgs/./logo.png')).toThrow(PathTraversalError)
  })
})
