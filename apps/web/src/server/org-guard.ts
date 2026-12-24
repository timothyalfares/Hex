import { validateOrgSlug } from '@hex/core/schemas'
import type { WorkspaceRepository } from '@hex/db'
import { APIError } from 'better-auth/api'

export interface OrgCreationGuardInput {
  organization: { slug?: unknown; [key: string]: unknown }
  user: { id: string; emailVerified?: boolean | null }
  workspaceRepo: Pick<WorkspaceRepository, 'getOwnedOrgBillingSummary'>
}

/**
 * Enforces slug validation plus the anti-trial-hopping rule:
 * - A new user may create their 1st trial workspace before verifying email.
 * - Creating a 2nd+ workspace requires BOTH a verified email AND an existing
 *   owned workspace with an `active` paid Studio subscription.
 */
export async function guardCreateOrganization(input: OrgCreationGuardInput) {
  const { organization: orgInput, user, workspaceRepo } = input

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
  }

  return {
    data: {
      ...orgInput,
      slug: slugResult.slug,
    },
  }
}
