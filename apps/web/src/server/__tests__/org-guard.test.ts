import { InMemoryRateLimitAdapter } from '@hex/adapters'
import type { WorkspaceRepository } from '@hex/db'
import { APIError } from 'better-auth/api'
import { describe, expect, it, vi } from 'vitest'
import { guardCreateOrganization } from '../org-guard'

function makeRepo(ownedCount: number, hasActiveStudio: boolean) {
  return {
    getOwnedOrgBillingSummary: vi
      .fn<WorkspaceRepository['getOwnedOrgBillingSummary']>()
      .mockResolvedValue({
        ownedCount,
        hasActiveStudio,
      }),
  }
}

describe('guardCreateOrganization', () => {
  it('allows a new unverified user to create their first trial workspace', async () => {
    const workspaceRepo = makeRepo(0, false)
    const res = await guardCreateOrganization({
      organization: { name: 'Studio One', slug: 'studio-one' },
      user: { id: 'u1', emailVerified: false },
      workspaceRepo,
    })
    expect(res.data.slug).toBe('studio-one')
    expect(workspaceRepo.getOwnedOrgBillingSummary).toHaveBeenCalledWith('u1')
  })

  it('rejects missing or reserved slugs before querying org summary', async () => {
    const workspaceRepo = makeRepo(0, false)
    await expect(
      guardCreateOrganization({
        organization: { name: 'Bad' },
        user: { id: 'u1', emailVerified: true },
        workspaceRepo,
      }),
    ).rejects.toBeInstanceOf(APIError)
    await expect(
      guardCreateOrganization({
        organization: { name: 'Api', slug: 'api' },
        user: { id: 'u1', emailVerified: true },
        workspaceRepo,
      }),
    ).rejects.toBeInstanceOf(APIError)
    expect(workspaceRepo.getOwnedOrgBillingSummary).not.toHaveBeenCalled()
  })

  it('blocks creating a 2nd workspace when email is not verified', async () => {
    const workspaceRepo = makeRepo(1, true)
    await expect(
      guardCreateOrganization({
        organization: { name: 'Studio Two', slug: 'studio-two' },
        user: { id: 'u1', emailVerified: false },
        workspaceRepo,
      }),
    ).rejects.toMatchObject({ status: 'FORBIDDEN' })
  })

  it('blocks creating a 2nd workspace when verified user has no active Studio plan', async () => {
    const workspaceRepo = makeRepo(1, false)
    await expect(
      guardCreateOrganization({
        organization: { name: 'Studio Two', slug: 'studio-two' },
        user: { id: 'u1', emailVerified: true },
        workspaceRepo,
      }),
    ).rejects.toMatchObject({ status: 'FORBIDDEN' })
  })

  it('allows creating a 2nd workspace when verified user owns an active Studio workspace', async () => {
    const workspaceRepo = makeRepo(1, true)
    const res = await guardCreateOrganization({
      organization: { name: 'Studio Two', slug: 'studio-two' },
      user: { id: 'u1', emailVerified: true },
      workspaceRepo,
    })
    expect(res.data.slug).toBe('studio-two')
  })

  it('blocks concurrent burst attempts to create multiple first trial workspaces', async () => {
    const workspaceRepo = makeRepo(0, false)
    const rateLimitPort = new InMemoryRateLimitAdapter()

    const first = await guardCreateOrganization({
      organization: { name: 'Studio One', slug: 'studio-one' },
      user: { id: 'u-burst', emailVerified: false },
      workspaceRepo,
      rateLimitPort,
    })
    expect(first.data.slug).toBe('studio-one')

    await expect(
      guardCreateOrganization({
        organization: { name: 'Studio Dup', slug: 'studio-dup' },
        user: { id: 'u-burst', emailVerified: false },
        workspaceRepo,
        rateLimitPort,
      }),
    ).rejects.toMatchObject({ status: 'TOO_MANY_REQUESTS' })
  })
})
