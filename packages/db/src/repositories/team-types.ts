import type { InviteTeamMemberInput, WorkspaceRole } from '@hex/core/roles'

export interface TeamMemberRecord {
  id: string
  userId: string
  name: string
  email: string
  role: string
  createdAt: Date
}

export interface TeamInvitationRecord {
  id: string
  organizationId: string
  email: string
  role: string
  status: string
  expiresAt: Date
  createdAt: Date
  inviterId: string
}

export interface TeamRepository {
  /** Members plus pending invitations, always scoped to `organizationId`. */
  list(organizationId: string): Promise<{
    members: TeamMemberRecord[]
    invitations: TeamInvitationRecord[]
  }>
  /** Throws `ALREADY_MEMBER` / `ALREADY_INVITED` (409) on duplicates. Writes `team.invited`. */
  createInvitation(
    organizationId: string,
    actorId: string,
    input: InviteTeamMemberInput,
  ): Promise<TeamInvitationRecord>
  /** Returns null when the invitation is not a pending one in this org. Writes `team.invite_canceled`. */
  cancelInvitation(
    organizationId: string,
    actorId: string,
    invitationId: string,
  ): Promise<TeamInvitationRecord | null>
  /** Looks up a single pending invitation scoped to `organizationId` without mutating it. */
  findPendingInvitationById(
    organizationId: string,
    invitationId: string,
  ): Promise<TeamInvitationRecord | null>
  /** Extends expiry of a pending invitation. Returns null when not found in this org. */
  resendInvitation(
    organizationId: string,
    invitationId: string,
  ): Promise<TeamInvitationRecord | null>
  /**
   * Guarded role change (via `guardRoleChange`) inside a transaction that locks the org's owner
   * rows. Throws `NOT_FOUND` (cross-tenant), `FORBIDDEN_ROLE`, `LAST_OWNER`, `VALIDATION_ERROR`
   * (no change). Writes `team.role_changed` (ids and roles only).
   */
  updateMemberRole(
    organizationId: string,
    actor: { userId: string; roles: readonly string[] },
    memberId: string,
    newRole: WorkspaceRole,
  ): Promise<TeamMemberRecord>
  /**
   * Guarded removal, or leave when the target is the actor (via `guardMemberRemoval`). Clears the
   * removed user's active workspace on sessions pointing at this org. Writes `team.member_removed`.
   */
  removeMember(
    organizationId: string,
    actor: { userId: string; roles: readonly string[] },
    memberId: string,
  ): Promise<{ id: string; userId: string; self: boolean }>
}
