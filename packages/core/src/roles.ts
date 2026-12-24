import { z } from 'zod'
import { WORKSPACE_ROLES, type WorkspaceRole, hasAdminRole } from './schemas'

export { WORKSPACE_ROLES }
export type { WorkspaceRole }

/** Roles that can be handed out through an invitation. `owner` is never invitable. */
export const INVITABLE_ROLES = ['admin', 'member'] as const
export type InvitableRole = (typeof INVITABLE_ROLES)[number]

export const InviteTeamMemberSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
    role: z.enum(INVITABLE_ROLES),
  })
  .strict()
export type InviteTeamMemberInput = z.infer<typeof InviteTeamMemberSchema>

export const UpdateMemberRoleSchema = z
  .object({
    role: z.enum(WORKSPACE_ROLES),
  })
  .strict()
export type UpdateMemberRoleInput = z.infer<typeof UpdateMemberRoleSchema>

export type TeamGuardCode = 'FORBIDDEN_ROLE' | 'FORBIDDEN_TARGET' | 'LAST_OWNER' | 'NO_CHANGE'

export type TeamGuardResult = { ok: true } | { ok: false; code: TeamGuardCode; message: string }

const ok: TeamGuardResult = { ok: true }
const deny = (code: TeamGuardCode, message: string): TeamGuardResult => ({
  ok: false,
  code,
  message,
})

function isOwner(roles: readonly string[]): boolean {
  return roles.includes('owner')
}

/** Owners and admins may manage the team. */
export function canManageTeam(actorRoles: readonly string[]): boolean {
  return hasAdminRole(actorRoles)
}

/** Owners may assign any role; admins may assign `admin` or `member` only. */
export function canAssignRole(actorRoles: readonly string[], role: WorkspaceRole): boolean {
  if (isOwner(actorRoles)) return true
  if (actorRoles.includes('admin')) return role !== 'owner'
  return false
}

/** Owners may act on anyone; admins may not act on owners. */
export function canModifyMember(
  actorRoles: readonly string[],
  targetRoles: readonly string[],
): boolean {
  if (isOwner(actorRoles)) return true
  if (actorRoles.includes('admin')) return !isOwner(targetRoles)
  return false
}

export interface RoleChangeGuardInput {
  actorRoles: readonly string[]
  targetRoles: readonly string[]
  newRole: WorkspaceRole
  /** Current number of members holding the `owner` role in this workspace. */
  ownerCount: number
}

/** Validates a role change before it reaches Better Auth. */
export function guardRoleChange(input: RoleChangeGuardInput): TeamGuardResult {
  const { actorRoles, targetRoles, newRole, ownerCount } = input
  if (!canManageTeam(actorRoles)) {
    return deny('FORBIDDEN_ROLE', 'Only workspace owners or admins can change roles.')
  }
  if (!canModifyMember(actorRoles, targetRoles)) {
    return deny('FORBIDDEN_TARGET', 'Admins cannot change an owner’s role.')
  }
  if (!canAssignRole(actorRoles, newRole)) {
    return deny('FORBIDDEN_ROLE', 'Only an owner can grant the owner role.')
  }
  if (targetRoles.length === 1 && targetRoles[0] === newRole) {
    return deny('NO_CHANGE', 'Member already has this role.')
  }
  if (isOwner(targetRoles) && newRole !== 'owner' && ownerCount <= 1) {
    return deny('LAST_OWNER', 'A workspace must keep at least one owner.')
  }
  return ok
}

export interface RemoveMemberGuardInput {
  actorRoles: readonly string[]
  targetRoles: readonly string[]
  /** True when the actor is removing their own membership (leaving). */
  isSelf: boolean
  ownerCount: number
}

/** Validates removing a member, or a member leaving the workspace. */
export function guardMemberRemoval(input: RemoveMemberGuardInput): TeamGuardResult {
  const { actorRoles, targetRoles, isSelf, ownerCount } = input
  if (!isSelf) {
    if (!canManageTeam(actorRoles)) {
      return deny('FORBIDDEN_ROLE', 'Only workspace owners or admins can remove members.')
    }
    if (!canModifyMember(actorRoles, targetRoles)) {
      return deny('FORBIDDEN_TARGET', 'Admins cannot remove an owner.')
    }
  }
  if (isOwner(targetRoles) && ownerCount <= 1) {
    return deny('LAST_OWNER', 'A workspace must keep at least one owner.')
  }
  return ok
}

/** Validates inviting a role (cancel/resend only need `canManageTeam`). */
export function guardInvite(actorRoles: readonly string[], role: WorkspaceRole): TeamGuardResult {
  if (!canManageTeam(actorRoles)) {
    return deny('FORBIDDEN_ROLE', 'Only workspace owners or admins can invite teammates.')
  }
  if (!(INVITABLE_ROLES as readonly string[]).includes(role)) {
    return deny('FORBIDDEN_ROLE', 'Invitations can only grant the admin or member role.')
  }
  return ok
}
