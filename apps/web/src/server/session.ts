import {
  DrizzleWorkspaceRepository,
  type MembershipWithOrg,
  type WorkspaceOrganizationSummary,
} from '@hex/db'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { getAuth } from './auth'
import { getDb } from './db'

export interface TenantContext {
  userId: string
  userName: string
  userEmail: string
  userEmailVerified: boolean
  organizationId: string
  organization: WorkspaceOrganizationSummary
  roles: string[]
}

export type TenantResolution =
  | { status: 'ok'; tenant: TenantContext }
  | { status: 'unauthenticated' }
  | { status: 'no_active_workspace'; userId: string }
  | { status: 'revoked'; userId: string }

export async function resolveTenantFromHeaders(reqHeaders: Headers): Promise<TenantResolution> {
  const sessionResult = await getAuth().api.getSession({ headers: reqHeaders })
  if (!sessionResult?.session || !sessionResult.user) {
    return { status: 'unauthenticated' }
  }

  const activeOrganizationId = sessionResult.session.activeOrganizationId
  if (!activeOrganizationId) {
    return { status: 'no_active_workspace', userId: sessionResult.user.id }
  }

  const workspaceRepo = new DrizzleWorkspaceRepository(getDb())
  const membership = await workspaceRepo.findMembershipWithOrg(
    sessionResult.user.id,
    activeOrganizationId,
  )
  if (!membership) {
    return { status: 'revoked', userId: sessionResult.user.id }
  }

  return {
    status: 'ok',
    tenant: {
      userId: sessionResult.user.id,
      userName: sessionResult.user.name,
      userEmail: sessionResult.user.email,
      userEmailVerified: Boolean(sessionResult.user.emailVerified),
      organizationId: membership.organization.id,
      organization: membership.organization,
      roles: membership.roles,
    },
  }
}

export interface PageTenantResult {
  tenant: TenantContext
  organizations: MembershipWithOrg[]
}

/**
 * Verifies session + live workspace membership directly in every Server Component
 * (never relying solely on layout guards, which Next.js skips on soft navigation).
 * Wrapped in React `cache()` so layout + page share one auth/membership round trip per request.
 */
export const requirePageTenant = cache(async (): Promise<PageTenantResult> => {
  const reqHeaders = await headers()
  const resolution = await resolveTenantFromHeaders(reqHeaders)

  if (resolution.status === 'unauthenticated') {
    redirect('/login')
  }
  if (resolution.status === 'no_active_workspace' || resolution.status === 'revoked') {
    redirect('/onboarding')
  }

  const workspaceRepo = new DrizzleWorkspaceRepository(getDb())
  const organizations = await workspaceRepo.listUserOrganizations(resolution.tenant.userId)
  return {
    tenant: resolution.tenant,
    organizations,
  }
})
