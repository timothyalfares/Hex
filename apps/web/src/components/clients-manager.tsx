'use client'

import { Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { type FormEvent, useState } from 'react'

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

export function ClientsManager({ initialClients, initialTotal, canDelete }: ClientsManagerProps) {
  const [clients, setClients] = useState<SerializedClient[]>(initialClients)
  const [total, setTotal] = useState<number>(initialTotal)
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

  async function refreshClients(searchText = query) {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (searchText.trim().length > 0) {
        params.set('q', searchText.trim())
      }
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
    } catch {
      setError('Failed to fetch clients.')
    } finally {
      setLoading(false)
    }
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

  async function handleDelete(client: SerializedClient) {
    const confirmed = window.confirm(
      `Delete ${client.name}? Clients with linked projects or invoices cannot be deleted.`,
    )
    if (!confirmed) return

    setError(null)
    try {
      const res = await fetch(`/api/v1/clients/${client.id}`, {
        method: 'DELETE',
      })
      if (res.status === 204) {
        await refreshClients()
        return
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string }
      } | null
      setError(body?.error?.message ?? 'Could not delete client.')
    } catch {
      setError('Failed to delete client.')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Clients</h1>
          <p className="text-sm text-slate-500">
            {total} {total === 1 ? 'client' : 'clients'} in this workspace
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          New client
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void refreshClients(query)
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, email, or company..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? 'Searching...' : 'Search'}
        </button>
      </form>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {clients.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">No clients found</p>
            <p className="mt-1 text-sm text-slate-500">
              {query.trim()
                ? 'Try clearing your search filter.'
                : 'Add your first client to start managing proposals and invoices.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Name</th>
                  <th className="px-5 py-3 font-medium">Email</th>
                  <th className="px-5 py-3 font-medium">Company</th>
                  <th className="px-5 py-3 font-medium">Phone</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {clients.map((client) => (
                  <tr key={client.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-medium text-slate-900">{client.name}</td>
                    <td className="px-5 py-3.5 text-slate-600">{client.email}</td>
                    <td className="px-5 py-3.5 text-slate-600">{client.company ?? '—'}</td>
                    <td className="px-5 py-3.5 text-slate-600">{client.phone ?? '—'}</td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(client)}
                          aria-label={`Edit ${client.name}`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(client)}
                            aria-label={`Delete ${client.name}`}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editing ? 'Edit client' : 'New client'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              <div>
                <label
                  htmlFor="client-name"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Name *
                </label>
                <input
                  id="client-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="client-email"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Email *
                </label>
                <input
                  id="client-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="client-company"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Company
                </label>
                <input
                  id="client-company"
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="client-phone"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Phone
                </label>
                <input
                  id="client-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="client-notes"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Notes
                </label>
                <textarea
                  id="client-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              {formError ? (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {formError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editing ? 'Save changes' : 'Create client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  )
}
