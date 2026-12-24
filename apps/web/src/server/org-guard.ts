import type { RateLimitPort } from '@hex/core/ports'
import { validateOrgSlug } from '@hex/core/schemas'
import type { WorkspaceRepository } from '@hex/db'
import { APIError } from 'better-auth/api'
import { checkRateLimitSafe } from './services'

export const FIRST_ORG_CREATE_WINDOW_SECONDS = 30

export interface OrgCreationGuardInput {
  organization: { slug?: unknown; [key: string]: unknown }
  user: { id: string; emailVerified?: boolean | null }
  workspaceRepo: Pick<WorkspaceRepository, 'getOwnedOrgBillingSummary'>
  rateLimitPort?: RateLimitPort
}

/**
 * Enforces slug validation plus the anti-trial-hopping rule:
 * - A new user may create their 1st trial workspace before verifying email.
 * - Creating a 2nd+ workspace requires BOTH a verified email AND an existing
 *   owned workspace with an `active` paid Studio subscription.
 * - Serializes concurrent first-workspace creation bursts via `RateLimitPort`
 *   so parallel requests cannot both observe `ownedCount === 0`.
 */
export async function guardCreateOrganization(input: OrgCreationGuardInput) {
  const { organization: orgInput, user, workspaceRepo, rateLimitPort } = input

  if (typeof orgInput.slug !== 'string') {
    throw new APIError('BAD_REQUEST', {
      message: 'Workspace URL slug is required.',
    })
  }
  const slugResult = validateOrgSlug(orgInput.slug)
  if (!slugResult.valid) {
    throw new APIError('BAD_REQUEST', {
      message: slugResult.reason,
    })
  }

  const summary = await workspaceRepo.getOwnedOrgBillingSummary(user.id)
  if (summary.ownedCount >= 1) {
    if (!user.emailVerified) {
      throw new APIError('FORBIDDEN', {
        message: 'Verify your email address before creating another workspace.',
      })
    }
    if (!summary.hasActiveStudio) {
      throw new APIError('FORBIDDEN', {
        message: 'Upgrade your existing workspace to Studio before creating another workspace.',
      })
    }
  } else if (rateLimitPort) {
    const burst = await checkRateLimitSafe(
      rateLimitPort,
      `org-create-first:${user.id}`,
      1,
      FIRST_ORG_CREATE_WINDOW_SECONDS,
    )
    if (!burst.allowed) {
      throw new APIError('TOO_MANY_REQUESTS', {
        message: 'Workspace creation already in progress. Please try again shortly.',
      })
    }
  }

  return {
    data: {
      ...orgInput,
      slug: slugResult.slug,
    },
  }
}
