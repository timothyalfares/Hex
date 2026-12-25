'use client'

import { INVITABLE_ROLES } from '@hex/core/roles'
import { parseRoleList } from '@hex/core/schemas'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'
import { ConfirmDialog } from './confirm-dialog'

interface TeamMemberView {
  id: string
  userId: string
  name: string
  email: string
  role: string
}

interface TeamInvitationView {
  id: string
  email: string
  role: string
  expiresAt: string
}

interface TeamManagerProps {
  currentUserId: string
  canManage: boolean
  initialMembers: TeamMemberView[]
  initialInvitations: TeamInvitationView[]
}

const inputClass =
  'rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:bg-surface-low'
const linkButtonClass =
  'text-xs font-semibold text-on-surface-variant hover:text-on-surface disabled:opacity-50'

export function TeamManager({
  currentUserId,
  canManage,
  initialMembers,
  initialInvitations,
}: TeamManagerProps) {
  const router = useRouter()
  const [members, setMembers] = useState(initialMembers)
  const [invitations, setInvitations] = useState(initialInvitations)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<(typeof INVITABLE_ROLES)[number]>('member')
  const [busy, setBusy] = useState(false)
  const [confirmMember, setConfirmMember] = useState<TeamMemberView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function call<T>(
    path: string,
    method: string,
    body?: unknown,
    fallback = 'Request failed.',
  ): Promise<T | null> {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch(`/api/v1/team${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const data = (await res.json().catch(() => null)) as
        | (T & { error?: { message?: string } })
        | null
      if (!res.ok) {
        setError(data?.error?.message ?? fallback)
        return null
      }
      return data as T
    } catch {
      setError(fallback)
      return null
    } finally {
      setBusy(false)
    }
  }

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canManage || email.trim() === '') return
    const data = await call<{ invitation: TeamInvitationView }>(
      '/invitations',
      'POST',
      { email: email.trim(), role },
      'Could not send invitation.',
    )
    if (!data) return
    setInvitations((prev) => [...prev, data.invitation])
    setEmail('')
    setNotice('Invitation sent.')
  }

  async function handleResend(id: string) {
    const data = await call<{ invitation: TeamInvitationView }>(
      `/invitations/${encodeURIComponent(id)}/resend`,
      'POST',
      {},
      'Could not resend invitation.',
    )
    if (!data) return
    setInvitations((prev) => prev.map((i) => (i.id === id ? data.invitation : i)))
    setNotice('Invitation resent.')
  }

  async function handleCancel(id: string) {
    const data = await call<unknown>(
      `/invitations/${encodeURIComponent(id)}`,
      'DELETE',
      undefined,
      'Could not cancel invitation.',
    )
    if (!data) return
    setInvitations((prev) => prev.filter((i) => i.id !== id))
  }

  async function handleRoleChange(memberId: string, next: string) {
    const data = await call<{ member: TeamMemberView }>(
      `/members/${encodeURIComponent(memberId)}`,
      'PATCH',
      { role: next },
      'Could not change role.',
    )
    if (!data) {
      router.refresh()
      return
    }
    setMembers((prev) => prev.map((m) => (m.id === memberId ? data.member : m)))
    setNotice('Role updated.')
  }

  function handleRemove(member: TeamMemberView) {
    setConfirmMember(member)
  }

  async function executeRemoveMember() {
    if (!confirmMember) return
    const member = confirmMember
    const self = member.userId === currentUserId
    const data = await call<unknown>(
      `/members/${encodeURIComponent(member.id)}`,
      'DELETE',
      undefined,
      self ? 'Could not leave workspace.' : 'Could not remove member.',
    )
    setConfirmMember(null)
    if (!data) return
    if (self) {
      window.location.assign('/dashboard')
      return
    }
    setMembers((prev) => prev.filter((m) => m.id !== member.id))
    setNotice('Member removed.')
  }

  return (
    <div className="max-w-3xl space-y-6">
      {error ? (
        <p
          role="alert"
          className="rounded-lg bg-danger-container px-3.5 py-2.5 text-xs font-medium text-on-danger-container"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <output className="block rounded-lg bg-surface-low px-3.5 py-2.5 text-xs font-medium">
          {notice}
        </output>
      ) : null}

      {canManage ? (
        <form
          onSubmit={handleInvite}
          className="space-y-3 rounded-xl border border-surface-highest bg-surface-lowest p-6"
        >
          <h2 className="font-headline text-[16px] font-bold text-on-surface">Invite a teammate</h2>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="email"
              required
              aria-label="Email address"
              placeholder="teammate@studio.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`${inputClass} flex-1`}
            />
            <select
              aria-label="Role"
              value={role}
              onChange={(e) => setRole(e.target.value as (typeof INVITABLE_ROLES)[number])}
              className={inputClass}
            >
              {INVITABLE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-50"
            >
              Invite
            </button>
          </div>
        </form>
      ) : (
        <p className="rounded-lg bg-surface-low px-3.5 py-2.5 text-xs font-medium text-on-surface-variant">
          Only workspace owners or admins can invite or manage teammates.
        </p>
      )}

      <section className="rounded-xl border border-surface-highest bg-surface-lowest p-6">
        <h2 className="mb-3 font-headline text-[16px] font-bold text-on-surface">Members</h2>
        <ul className="divide-y divide-surface-highest">
          {(() => {
            const ownerCount = members.filter((member) =>
              parseRoleList(member.role).includes('owner'),
            ).length
            return members.map((m) => {
              const self = m.userId === currentUserId
              const isOwner = parseRoleList(m.role).includes('owner')
              const isSoleOwner = isOwner && ownerCount === 1
              return (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-on-surface">
                      {m.name}
                      {self ? ' (you)' : ''}
                    </p>
                    <p className="truncate text-xs text-on-surface-variant">{m.email}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    {canManage && !isOwner && !self ? (
                      <select
                        aria-label={`Role for ${m.name}`}
                        value={m.role}
                        disabled={busy}
                        onChange={(e) => handleRoleChange(m.id, e.target.value)}
                        className={inputClass}
                      >
                        {INVITABLE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs font-semibold capitalize text-on-surface-variant">
                        {m.role}
                      </span>
                    )}
                    {(canManage && !isOwner && !self) || (self && !isSoleOwner) ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemove(m)}
                        className={linkButtonClass}
                      >
                        {self ? 'Leave' : 'Remove'}
                      </button>
                    ) : null}
                  </div>
                </li>
              )
            })
          })()}
        </ul>
      </section>

      <section className="rounded-xl border border-surface-highest bg-surface-lowest p-5">
        <h2 className="mb-2.5 font-headline text-[14px] font-bold text-on-surface">
          Role permissions
        </h2>
        <dl className="grid gap-2.5 text-xs text-on-surface-variant sm:grid-cols-3">
          <div className="rounded-lg bg-surface-low p-3">
            <dt className="font-semibold text-on-surface">Owner</dt>
            <dd className="mt-1 leading-relaxed">
              Full workspace control, including exclusive access to connect and manage Stripe payout
              accounts. Cannot be modified or removed by admins.
            </dd>
          </div>
          <div className="rounded-lg bg-surface-low p-3">
            <dt className="font-semibold text-on-surface">Admin</dt>
            <dd className="mt-1 leading-relaxed">
              Invite/manage teammates, edit workspace settings and subscription billing, delete
              records, rotate portal links, and manage invoices and negative scope credits.
            </dd>
          </div>
          <div className="rounded-lg bg-surface-low p-3">
            <dt className="font-semibold text-on-surface">Member</dt>
            <dd className="mt-1 leading-relaxed">
              Create and edit clients, projects, milestones, and positive change orders; cannot
              manage team members, billing/payouts, invoices, or delete records.
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-xl border border-surface-highest bg-surface-lowest p-6">
        <h2 className="mb-3 font-headline text-[16px] font-bold text-on-surface">
          Pending invitations
        </h2>
        {invitations.length === 0 ? (
          <p className="text-sm text-on-surface-variant">No pending invitations.</p>
        ) : (
          <ul className="divide-y divide-surface-highest">
            {invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-on-surface">{i.email}</p>
                  <p className="text-xs capitalize text-on-surface-variant">{i.role}</p>
                </div>
                {canManage ? (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResend(i.id)}
                      className={linkButtonClass}
                    >
                      Resend
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCancel(i.id)}
                      className={linkButtonClass}
                    >
                      Cancel
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirmMember !== null}
        title={confirmMember?.userId === currentUserId ? 'Leave workspace?' : 'Remove member?'}
        description={
          confirmMember?.userId === currentUserId
            ? 'You will lose access to this workspace until invited back.'
            : `Remove ${confirmMember?.name ?? 'this member'} from this workspace?`
        }
        confirmLabel={confirmMember?.userId === currentUserId ? 'Leave workspace' : 'Remove member'}
        busy={busy}
        onCancel={() => setConfirmMember(null)}
        onConfirm={() => {
          void executeRemoveMember()
        }}
      />
    </div>
  )
}
