import { describe, expect, it } from 'vitest'
import {
  InviteTeamMemberSchema,
  UpdateMemberRoleSchema,
  canAssignRole,
  canManageTeam,
  canModifyMember,
  guardInvite,
  guardMemberRemoval,
  guardRoleChange,
} from '../roles'

describe('schemas', () => {
  it('normalizes invite email and rejects owner role / unknown keys', () => {
    expect(InviteTeamMemberSchema.parse({ email: '  Foo@Bar.COM ', role: 'admin' })).toEqual({
      email: 'foo@bar.com',
      role: 'admin',
    })
    expect(InviteTeamMemberSchema.safeParse({ email: 'a@b.co', role: 'owner' }).success).toBe(false)
    expect(InviteTeamMemberSchema.safeParse({ email: 'nope', role: 'member' }).success).toBe(false)
    expect(
      InviteTeamMemberSchema.safeParse({ email: 'a@b.co', role: 'member', x: 1 }).success,
    ).toBe(false)
  })

  it('validates member role updates', () => {
    expect(UpdateMemberRoleSchema.safeParse({ role: 'owner' }).success).toBe(true)
    expect(UpdateMemberRoleSchema.safeParse({ role: 'root' }).success).toBe(false)
  })
})

describe('permissions', () => {
  it('canManageTeam', () => {
    expect(canManageTeam(['owner'])).toBe(true)
    expect(canManageTeam(['admin'])).toBe(true)
    expect(canManageTeam(['member'])).toBe(false)
    expect(canManageTeam([])).toBe(false)
  })

  it('canAssignRole', () => {
    expect(canAssignRole(['owner'], 'owner')).toBe(true)
    expect(canAssignRole(['admin'], 'owner')).toBe(false)
    expect(canAssignRole(['admin'], 'admin')).toBe(true)
    expect(canAssignRole(['member'], 'member')).toBe(false)
  })

  it('canModifyMember', () => {
    expect(canModifyMember(['owner'], ['owner'])).toBe(true)
    expect(canModifyMember(['admin'], ['owner'])).toBe(false)
    expect(canModifyMember(['admin'], ['member', 'owner'])).toBe(false)
    expect(canModifyMember(['admin'], ['admin'])).toBe(true)
    expect(canModifyMember(['member'], ['member'])).toBe(false)
  })
})

describe('guardInvite', () => {
  it('allows admins/owners to invite admin or member', () => {
    expect(guardInvite(['admin'], 'member').ok).toBe(true)
    expect(guardInvite(['owner'], 'admin').ok).toBe(true)
  })
  it('denies members and owner invites', () => {
    expect(guardInvite(['member'], 'member')).toMatchObject({ ok: false, code: 'FORBIDDEN_ROLE' })
    expect(guardInvite(['owner'], 'owner')).toMatchObject({ ok: false, code: 'FORBIDDEN_ROLE' })
  })
})

describe('guardRoleChange', () => {
  const base = { ownerCount: 2 }
  it('owner can promote member to owner', () => {
    expect(
      guardRoleChange({ ...base, actorRoles: ['owner'], targetRoles: ['member'], newRole: 'owner' })
        .ok,
    ).toBe(true)
  })
  it('admin cannot grant owner (no self-promotion)', () => {
    expect(
      guardRoleChange({ ...base, actorRoles: ['admin'], targetRoles: ['admin'], newRole: 'owner' }),
    ).toMatchObject({ ok: false, code: 'FORBIDDEN_ROLE' })
  })
  it('admin cannot demote an owner', () => {
    expect(
      guardRoleChange({
        ...base,
        actorRoles: ['admin'],
        targetRoles: ['owner'],
        newRole: 'member',
      }),
    ).toMatchObject({ ok: false, code: 'FORBIDDEN_TARGET' })
  })
  it('member cannot change roles', () => {
    expect(
      guardRoleChange({
        ...base,
        actorRoles: ['member'],
        targetRoles: ['member'],
        newRole: 'admin',
      }),
    ).toMatchObject({ ok: false, code: 'FORBIDDEN_ROLE' })
  })
  it('rejects no-op changes', () => {
    expect(
      guardRoleChange({ ...base, actorRoles: ['owner'], targetRoles: ['admin'], newRole: 'admin' }),
    ).toMatchObject({ ok: false, code: 'NO_CHANGE' })
  })
  it('blocks demoting the last owner but allows it with another owner', () => {
    expect(
      guardRoleChange({
        actorRoles: ['owner'],
        targetRoles: ['owner'],
        newRole: 'admin',
        ownerCount: 1,
      }),
    ).toMatchObject({ ok: false, code: 'LAST_OWNER' })
    expect(
      guardRoleChange({
        actorRoles: ['owner'],
        targetRoles: ['owner'],
        newRole: 'admin',
        ownerCount: 2,
      }).ok,
    ).toBe(true)
  })
})

describe('guardMemberRemoval', () => {
  it('admin can remove a member but not an owner', () => {
    expect(
      guardMemberRemoval({
        actorRoles: ['admin'],
        targetRoles: ['member'],
        isSelf: false,
        ownerCount: 1,
      }).ok,
    ).toBe(true)
    expect(
      guardMemberRemoval({
        actorRoles: ['admin'],
        targetRoles: ['owner'],
        isSelf: false,
        ownerCount: 2,
      }),
    ).toMatchObject({ ok: false, code: 'FORBIDDEN_TARGET' })
  })
  it('plain member cannot remove others but can leave', () => {
    expect(
      guardMemberRemoval({
        actorRoles: ['member'],
        targetRoles: ['member'],
        isSelf: false,
        ownerCount: 1,
      }),
    ).toMatchObject({ ok: false, code: 'FORBIDDEN_ROLE' })
    expect(
      guardMemberRemoval({
        actorRoles: ['member'],
        targetRoles: ['member'],
        isSelf: true,
        ownerCount: 1,
      }).ok,
    ).toBe(true)
  })
  it('last owner cannot be removed or leave', () => {
    expect(
      guardMemberRemoval({
        actorRoles: ['owner'],
        targetRoles: ['owner'],
        isSelf: true,
        ownerCount: 1,
      }),
    ).toMatchObject({ ok: false, code: 'LAST_OWNER' })
    expect(
      guardMemberRemoval({
        actorRoles: ['owner'],
        targetRoles: ['owner'],
        isSelf: true,
        ownerCount: 2,
      }).ok,
    ).toBe(true)
  })
})
