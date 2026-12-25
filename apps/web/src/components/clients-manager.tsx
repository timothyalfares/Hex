'use client'

import { Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { ConfirmDialog } from './confirm-dialog'
import { PaginationControls } from './pagination-controls'

const PAGE_SIZE = 50

export interface SerializedClient {
  id: string
  name: string
  email: string
  company: string | null
  phone: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

interface ClientsManagerProps {
  initialClients: SerializedClient[]
  initialTotal: number
  canDelete: boolean
}

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  )
}

export function ClientsManager({ initialClients, initialTotal, canDelete }: ClientsManagerProps) {
  const [clients, setClients] = useState<SerializedClient[]>(initialClients)
  const [total, setTotal] = useState<number>(initialTotal)
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<SerializedClient | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [company, setCompany] = useState('')
  const [phone, setPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<SerializedClient | null>(null)
  const [deleting, setDeleting] = useState(false)

  const hasSearch = query.trim().length > 0

  useEffect(() => {
    if (!modalOpen) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving) {
        setModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [modalOpen, saving])

  async function refreshClients(searchText = query, nextPage = page) {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (searchText.trim().length > 0) {
        params.set('q', searchText.trim())
      }
      params.set('limit', String(PAGE_SIZE))
      params.set('offset', String((nextPage - 1) * PAGE_SIZE))
      const res = await fetch(`/api/v1/clients?${params.toString()}`)
      const body = (await res.json()) as {
        clients?: SerializedClient[]
        total?: number
        error?: { message?: string }
      }
      if (!res.ok) {
        setError(body.error?.message ?? 'Could not load clients.')
        return
      }
      setClients(body.clients ?? [])
      setTotal(body.total ?? 0)
      setPage(nextPage)
    } catch {
      setError('Failed to fetch clients.')
    } finally {
      setLoading(false)
    }
  }

  function handleClearSearch() {
    setQuery('')
    void refreshClients('', 1)
  }

  function openCreateModal() {
    setEditing(null)
    setName('')
    setEmail('')
    setCompany('')
    setPhone('')
    setNotes('')
    setFormError(null)
    setModalOpen(true)
  }

  function openEditModal(client: SerializedClient) {
    setEditing(client)
    setName(client.name)
    setEmail(client.email)
    setCompany(client.company ?? '')
    setPhone(client.phone ?? '')
    setNotes(client.notes ?? '')
    setFormError(null)
    setModalOpen(true)
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setFormError(null)

    const payload = {
      name: name.trim(),
      email: email.trim().toLowerCase(),
      company: company.trim() || null,
      phone: phone.trim() || null,
      notes: notes.trim() || null,
    }

    try {
      const res = await fetch(editing ? `/api/v1/clients/${editing.id}` : '/api/v1/clients', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string }
        } | null
        setFormError(body?.error?.message ?? 'Could not save client.')
        return
      }
      setModalOpen(false)
      await refreshClients()
    } catch {
      setFormError('Failed to save client.')
    } finally {
      setSaving(false)
    }
  }

  function handleDelete(client: SerializedClient) {
    setConfirmDelete(client)
  }

  async function executeDeleteClient() {
    if (!confirmDelete) return
    const client = confirmDelete
    setDeleting(true)
    setError(null)
    try {
      const res = await fetch(`/api/v1/clients/${client.id}`, {
        method: 'DELETE',
      })
      if (res.status === 204) {
        setConfirmDelete(null)
        const nextPage = clients.length === 1 && page > 1 ? page - 1 : page
        await refreshClients(query, nextPage)
        return
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string }
      } | null
      setConfirmDelete(null)
      setError(body?.error?.message ?? 'Could not delete client.')
    } catch {
      setConfirmDelete(null)
      setError('Failed to delete client.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] text-on-surface sm:text-[36px]">
            Clients
          </h1>
          <p className="text-[15px] tabular-nums text-on-surface-variant">
            {hasSearch
              ? `${total} matching ${total === 1 ? 'client' : 'clients'}`
              : `${total} ${total === 1 ? 'client' : 'clients'} in this workspace`}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex w-fit items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New client
        </button>
      </header>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void refreshClients(query, 1)
        }}
        className="flex flex-col gap-2 sm:flex-row sm:items-center"
      >
        <div className="relative flex-1 sm:max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search clients"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, email, or company..."
            className="w-full rounded-lg border border-surface-highest bg-surface-lowest py-2 pl-9 pr-3 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-sm font-medium text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
          >
            {loading ? 'Searching...' : 'Search'}
          </button>

          {hasSearch ? (
            <button
              type="button"
              onClick={handleClearSearch}
              className="rounded-lg px-2.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:bg-surface-container hover:text-on-surface"
            >
              Clear
            </button>
          ) : null}
        </div>
      </form>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/20 bg-danger-container px-4 py-2.5 text-sm text-on-danger-container"
        >
          {error}
        </p>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-surface-highest bg-surface-lowest">
        {clients.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-surface-container text-on-surface-variant">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            {hasSearch ? (
              <>
                <p className="font-headline text-[18px] font-bold text-on-surface">
                  No matching clients
                </p>
                <p className="mt-1 max-w-sm text-sm text-on-surface-variant">
                  No clients matched your current search query.
                </p>
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="mt-4 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-sm font-medium text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface"
                >
                  Clear search
                </button>
              </>
            ) : (
              <>
                <p className="font-headline text-[18px] font-bold text-on-surface">
                  No clients yet
                </p>
                <p className="mt-1 max-w-sm text-sm text-on-surface-variant">
                  Add your first client to start managing projects, deliverable milestones, and
                  branded client portals.
                </p>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add your first client
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] table-fixed text-left text-sm">
              <thead className="border-b border-surface-highest bg-surface text-xs uppercase tracking-wide text-on-surface-variant">
                <tr>
                  <th className="w-[24%] px-4 py-3 font-semibold">Name</th>
                  <th className="w-[30%] px-4 py-3 font-semibold">Email</th>
                  <th className="w-[18%] px-4 py-3 font-semibold">Company</th>
                  <th className="w-[16%] px-4 py-3 font-semibold">Phone</th>
                  <th className="w-[12%] whitespace-nowrap px-4 py-3 text-right font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-highest">
                {clients.map((client) => (
                  <tr
                    key={client.id}
                    className="transition-colors duration-150 hover:bg-surface/60"
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container text-xs font-semibold text-on-surface-variant"
                        >
                          {getInitials(client.name)}
                        </span>
                        <span className="truncate font-medium text-on-surface">{client.name}</span>
                      </div>
                    </td>
                    <td
                      className="truncate px-4 py-3.5 text-on-surface-variant"
                      title={client.email}
                    >
                      {client.email}
                    </td>
                    <td
                      className="truncate px-4 py-3.5 text-on-surface-variant"
                      title={client.company ?? undefined}
                    >
                      {client.company ?? '—'}
                    </td>
                    <td className="truncate px-4 py-3.5 tabular-nums text-on-surface-variant">
                      {client.phone ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(client)}
                          aria-label={`Edit ${client.name}`}
                          className="rounded-lg p-1.5 text-on-surface-variant transition-colors duration-150 hover:bg-primary-tint hover:text-primary"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(client)}
                            aria-label={`Delete ${client.name}`}
                            className="rounded-lg border-l border-surface-highest py-1.5 pl-2.5 pr-1.5 text-on-surface-variant transition-colors duration-150 hover:border-transparent hover:bg-danger-container hover:text-on-danger-container"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <PaginationControls
              page={page}
              pageSize={PAGE_SIZE}
              total={total}
              loading={loading}
              onPageChange={(nextPage) => {
                void refreshClients(query, nextPage)
              }}
            />
          </div>
        )}
      </div>

      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="client-modal-title"
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="client-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                {editing ? 'Edit client' : 'New client'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label
                  htmlFor="client-name"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Name *
                </label>
                <input
                  id="client-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="client-email"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Email *
                </label>
                <input
                  id="client-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="client-company"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Company
                </label>
                <input
                  id="client-company"
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="client-phone"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Phone
                </label>
                <input
                  id="client-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="client-notes"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Notes
                </label>
                <textarea
                  id="client-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              {formError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-danger/20 bg-danger-container px-3 py-2 text-xs text-on-danger-container"
                >
                  {formError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editing ? 'Save changes' : 'Create client'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete client?"
        description={`Delete ${confirmDelete?.name ?? 'this client'}? Clients with linked projects or invoices cannot be deleted.`}
        confirmLabel="Delete client"
        busy={deleting}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          void executeDeleteClient()
        }}
      />
    </div>
  )
}
