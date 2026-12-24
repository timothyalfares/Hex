# Spec 007: Team Invites & Workspace Role Management

- **Status:** Implemented
- **Phase:** Stage 2 (Slice 7 — Beta → Paid Production Readiness)
- **Date:** 2026-12-24

## 1. Goal & User Flow

Studios are single-seat today. This slice lets an owner/admin invite teammates and manage their roles, using Better Auth's existing `organization` plugin (`invitation` and `member` tables already exist, so **no DB migration**).

1. Owner/admin opens `/dashboard/settings/team` and sees members (name, email, role) and pending invitations.
2. They enter an email and a role (`admin` | `member`) and click **Invite**. Hex sends an email through `EmailPort` with a link to `/accept-invite/[invitationId]`.
3. Invitee opens the link. If signed out, they are sent to sign-up or login (email pre-filled, then returned to the link). They click **Accept** and land in the workspace dashboard.
4. Owner/admin can change a member's role, remove a member, or cancel/resend a pending invite. A member can leave the workspace unless they are the last owner.

## 2. Scope

- **In scope:**
  - Wire `sendInvitationEmail` in `buildAuth()` through `EmailPort`, best-effort and non-PII logged, like the Slice 5 hooks.
  - A pure `@hex/core/roles` module: `WORKSPACE_ROLES`, `canManageTeam`, `canAssignRole`, `canRemoveMember` and last-owner guards, each with unit tests.
  - Team API at `/api/v1/team`: list members and invitations, invite, cancel, resend, update role, remove. Roles are enforced server-side, then delegated to Better Auth APIs.
  - `audit_log` entries for invite, role change and removal. Metadata holds ids and roles, not emails.
  - UI: `/dashboard/settings/team` page and `/accept-invite/[id]` page.
- **Out of scope:** per-resource permissions, seat-based billing (Slice 8), SSO/SCIM, ownership transfer UI, bulk invites, custom roles.

## 3. Data Model Changes

None. Uses existing `member(organization_id, user_id, role)` and `invitation(organization_id, email, role, status, expires_at, inviter_id)`.

All queries are scoped by `organizationId` from the tenant context. Invitation ids are never trusted without re-checking the org (or, on accept, the invitee's verified email).

## 4. API & Contracts

All routes use the auth + tenant middleware, a CSRF guard on mutations, and `.strict()` Zod.

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/v1/team` | any member | `{ members[], invitations[] }` (pending only) |
| POST | `/v1/team/invitations` | owner/admin | body `{ email, role: 'admin'｜'member' }` |
| POST | `/v1/team/invitations/:id/resend` | owner/admin | re-sends email, extends expiry |
| DELETE | `/v1/team/invitations/:id` | owner/admin | status → `canceled` |
| PATCH | `/v1/team/members/:memberId` | owner/admin | body `{ role }` |
| DELETE | `/v1/team/members/:memberId` | owner/admin, or self (leave) | |

Accepting an invitation goes through the Better Auth client `organization.acceptInvitation`. Better Auth checks that the signed-in user's email matches the invitation.

Rules enforced in `@hex/core/roles`:
- Only `owner` can grant or revoke `owner`. The invite API never accepts `owner`.
- An `admin` can manage `member` and `admin` roles but cannot modify an `owner`.
- The last `owner` can never be demoted, removed or left behind (`LAST_OWNER` 409).
- Emails are lowercased and trimmed. A duplicate pending invite for the same org and email returns 409 `ALREADY_INVITED`. An existing member returns 409 `ALREADY_MEMBER`.

## 5. Edge Cases & Security

- **Cross-tenant:** member and invitation ids are always resolved with `organizationId`, so another org's ids return 404.
- **Privilege escalation:** an admin cannot promote themselves or others to owner, and cannot demote or remove an owner. The server decides from the actor's roles and the target's current role, never from client-supplied roles.
- **Token and link safety:** the invitation id is an unguessable id. Accept requires a session whose verified email matches. Expired, canceled or already-accepted invites show a clear error.
- **Email enumeration:** the invite response is the same whether or not the email has an account.
- **Rate limiting:** invite and resend are rate limited per org using the existing `RateLimitPort`.
- **Active org:** after removal, the user's `activeOrganizationId` is cleared by Better Auth. Verify that the user is not left on a dangling session org.
- **Audit:** `team.invited`, `team.invite_canceled`, `team.role_changed` and `team.member_removed` rows record the actor, target ids and old/new roles.
- **Email failure:** a send failure does not roll back the invite, and the UI offers Resend.

## 6. Micro-Task Plan (one per turn, hard stop after each)

- [x] 7.0 This spec, with Tech Lead sign-off
- [x] 7.1 `@hex/core/roles` pure rules and tests (`pnpm --filter @hex/core test`)
- [x] 7.2 `sendInvitationEmail` hook and invitation email template, with tests (`pnpm --filter @hex/web test`)
- [x] 7.3 Team repository and `/v1/team` read plus invite/cancel/resend API, with tests
- [x] 7.4 Role change, remove member and leave API, with tests
- [x] 7.5 UI: `/dashboard/settings/team`
- [x] 7.6 UI: `/accept-invite/[id]`
- [x] 7.7 `security-audit` pass, `pnpm verify`, docs and roadmap update

## 7. Acceptance Criteria

- [x] Unit tests in `@hex/core` cover the role matrix and last-owner guard
- [x] API tests cover 403 for members, cross-tenant 404, duplicate invite, admin-vs-owner restrictions and audit rows
- [ ] UI smoke: invite → email in Mailpit → accept as a second user → role change → remove
- [x] `pnpm verify` passes
