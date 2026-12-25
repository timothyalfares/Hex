'use client'

import { type CurrencyCode, CurrencyCodeSchema } from '@hex/core/money'
import type { ProjectStatus } from '@hex/core/states'
import { ArrowRight, CheckCircle2, FolderOpen, Plus, Search, X, Zap } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { PaginationControls } from './pagination-controls'

const PAGE_SIZE = 50

export interface SerializedProject {
  id: string
  clientId: string
  clientName: string
  clientCompany: string | null
  title: string
  description: string | null
  status: ProjectStatus
  currency: CurrencyCode
  createdAt: string
  updatedAt: string
}

export interface ProjectClientOption {
  id: string
  name: string
  company: string | null
}

export interface ProjectSummaryCounts {
  active: number
  completed: number
  total: number
}

interface ProjectsManagerProps {
  initialProjects: SerializedProject[]
  initialTotal: number
  initialSummary: ProjectSummaryCounts
  clients: ProjectClientOption[]
  defaultCurrency: CurrencyCode
}

const STATUS_STYLES: Record<ProjectStatus, { label: string; badge: string; dot: string }> = {
  active: {
    label: 'Active',
    badge: 'bg-success-container text-on-success-container',
    dot: 'bg-success',
  },
  completed: {
    label: 'Completed',
    badge: 'bg-secondary-container text-on-secondary-container',
    dot: 'bg-secondary',
  },
  archived: {
    label: 'Archived',
    badge: 'bg-surface-high text-on-surface-variant',
    dot: 'bg-outline',
  },
  proposal: {
    label: 'Proposal',
    badge: 'bg-warning-container text-on-warning-container',
    dot: 'bg-warning',
  },
  inquiry: {
    label: 'Inquiry',
    badge: 'bg-primary-tint text-primary',
    dot: 'bg-primary',
  },
}

const STATUS_FILTERS: ReadonlyArray<{ value: ProjectStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
]

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

function formatShortDate(iso: string): string {
  return SHORT_DATE_FORMATTER.format(new Date(iso))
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

export function ProjectsManager({
  initialProjects,
  initialTotal,
  initialSummary,
  clients,
  defaultCurrency,
}: ProjectsManagerProps) {
  const router = useRouter()
  const [projects, setProjects] = useState<SerializedProject[]>(initialProjects)
  const [total, setTotal] = useState<number>(initialTotal)
  const [page, setPage] = useState(1)
  const [summary, setSummary] = useState<ProjectSummaryCounts>(initialSummary)
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | 'all'>('all')
  const [clientFilter, setClientFilter] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [knownClients, setKnownClients] = useState<ProjectClientOption[]>(clients)
  const [clientId, setClientId] = useState(clients[0]?.id ?? '')
  const [clientSearch, setClientSearch] = useState('')
  const [clientOptions, setClientOptions] = useState<ProjectClientOption[]>(clients)
  const [searchingClients, setSearchingClients] = useState(false)
  const [creatingClient, setCreatingClient] = useState(false)
  const [newClientName, setNewClientName] = useState('')
  const [newClientEmail, setNewClientEmail] = useState('')
  const [newClientCompany, setNewClientCompany] = useState('')
  const [savingClient, setSavingClient] = useState(false)
  const [newClientError, setNewClientError] = useState<string | null>(null)
  const [inlineClientNotice, setInlineClientNotice] = useState<string | null>(null)
  const searchSeqRef = useRef(0)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [currency, setCurrency] = useState<CurrencyCode>(defaultCurrency)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('new') === '1') {
      setModalOpen(true)
    }
  }, [])

  async function searchClients(term: string) {
    setClientSearch(term)
    const seq = searchSeqRef.current + 1
    searchSeqRef.current = seq
    const trimmed = term.trim()
    if (!trimmed) {
      setClientOptions(knownClients)
      setSearchingClients(false)
      if (!clientId && knownClients[0]?.id) setClientId(knownClients[0].id)
      return
    }
    setSearchingClients(true)
    setFormError(null)
    try {
      const res = await fetch(`/api/v1/clients?q=${encodeURIComponent(trimmed)}&limit=50`)
      if (searchSeqRef.current !== seq) return
      if (!res.ok) {
        setClientOptions([])
        setClientId('')
        setFormError('Unable to search clients. Please try again.')
        return
      }
      const data = (await res.json()) as { clients?: ProjectClientOption[] }
      const next = data.clients ?? []
      setClientOptions(next)
      if (next.length === 0) {
        setClientId('')
      } else if (!next.some((c) => c.id === clientId)) {
        setClientId(next[0]?.id ?? '')
      }
    } catch {
      if (searchSeqRef.current === seq) {
        setClientOptions([])
        setClientId('')
        setFormError('Unable to search clients. Please try again.')
      }
    } finally {
      if (searchSeqRef.current === seq) {
        setSearchingClients(false)
      }
    }
  }

  const hasActiveFilters =
    statusFilter !== 'all' || clientFilter.length > 0 || query.trim().length > 0

  useEffect(() => {
    if (!modalOpen) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving && !savingClient) {
        setModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [modalOpen, saving, savingClient])

  async function refreshProjects(overrides?: {
    q?: string
    status?: ProjectStatus | 'all'
    clientId?: string
    page?: number
  }) {
    const nextQ = overrides?.q ?? query
    const nextStatus = overrides?.status ?? statusFilter
    const nextClientId = overrides?.clientId ?? clientFilter
    const nextPage = overrides?.page ?? page

    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (nextQ.trim().length > 0) {
        params.set('q', nextQ.trim())
      }
      if (nextStatus !== 'all') {
        params.set('status', nextStatus)
      }
      if (nextClientId.length > 0) {
        params.set('clientId', nextClientId)
      }
      params.set('limit', String(PAGE_SIZE))
      params.set('offset', String((nextPage - 1) * PAGE_SIZE))

      const res = await fetch(`/api/v1/projects?${params.toString()}`)
      const body = (await res.json()) as {
        projects?: SerializedProject[]
        total?: number
        error?: { message?: string }
      }
      if (!res.ok) {
        setError(body.error?.message ?? 'Could not load projects.')
        return
      }
      setProjects(body.projects ?? [])
      setTotal(body.total ?? 0)
      setPage(nextPage)
    } catch {
      setError('Failed to fetch projects.')
    } finally {
      setLoading(false)
    }
  }

  function handleStatusChange(nextStatus: ProjectStatus | 'all') {
    setStatusFilter(nextStatus)
    void refreshProjects({ status: nextStatus, page: 1 })
  }

  function handleClientFilterChange(nextClientId: string) {
    setClientFilter(nextClientId)
    void refreshProjects({ clientId: nextClientId, page: 1 })
  }

  function handleClearFilters() {
    setStatusFilter('all')
    setClientFilter('')
    setQuery('')
    void refreshProjects({ q: '', status: 'all', clientId: '', page: 1 })
  }

  function openCreateModal() {
    setClientId(knownClients[0]?.id ?? '')
    setTitle('')
    setDescription('')
    setCurrency(defaultCurrency)
    setFormError(null)
    setClientSearch('')
    setClientOptions(knownClients)
    setSearchingClients(false)
    setCreatingClient(knownClients.length === 0)
    setNewClientName('')
    setNewClientEmail('')
    setNewClientCompany('')
    setNewClientError(null)
    setInlineClientNotice(null)
    setModalOpen(true)
  }

  async function handleCreateInlineClient() {
    const trimmedName = newClientName.trim()
    const trimmedEmail = newClientEmail.trim()
    const trimmedCompany = newClientCompany.trim()
    if (!trimmedName || !trimmedEmail) {
      setNewClientError('Enter both a client name and email address.')
      return
    }

    setSavingClient(true)
    setNewClientError(null)
    setFormError(null)
    try {
      const res = await fetch('/api/v1/clients', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          company: trimmedCompany || null,
        }),
      })
      const body = (await res.json().catch(() => null)) as {
        client?: ProjectClientOption
        error?: { message?: string }
      } | null
      if (!res.ok || !body?.client?.id) {
        setNewClientError(body?.error?.message ?? 'Could not create client.')
        return
      }
      const nextOption: ProjectClientOption = {
        id: body.client.id,
        name: body.client.name,
        company: body.client.company ?? null,
      }
      const nextKnown = [nextOption, ...knownClients.filter((c) => c.id !== nextOption.id)]
      setKnownClients(nextKnown)
      setClientOptions(nextKnown)
      setClientSearch('')
      setClientId(nextOption.id)
      setCreatingClient(false)
      setNewClientName('')
      setNewClientEmail('')
      setNewClientCompany('')
      setInlineClientNotice(`Added ${nextOption.name} — ready to create project.`)
    } catch {
      setNewClientError('Failed to create client.')
    } finally {
      setSavingClient(false)
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!clientId) {
      setFormError('Select a client before creating a project.')
      return
    }

    setSaving(true)
    setFormError(null)
    try {
      const res = await fetch('/api/v1/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          clientId,
          title: title.trim(),
          description: description.trim() || null,
          currency,
        }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string }
        } | null
        setFormError(body?.error?.message ?? 'Could not create project.')
        return
      }
      const created = (await res.json().catch(() => null)) as {
        project?: { id?: string }
      } | null
      setModalOpen(false)
      if (created?.project?.id) {
        router.push(`/dashboard/projects/${created.project.id}`)
        return
      }
      setSummary((prev) => ({
        ...prev,
        active: prev.active + 1,
        total: prev.total + 1,
      }))
      await refreshProjects()
    } catch {
      setFormError('Failed to create project.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Editorial page header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] text-on-surface sm:text-[36px]">
            Projects
          </h1>
          <p className="text-[15px] tabular-nums text-on-surface-variant">
            {total} {total === 1 ? 'project' : 'projects'} in this workspace
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex w-fit items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New project
        </button>
      </header>

      {/* Unified quiet KPI summary bar */}
      <section
        aria-label="Engagement summary"
        className="grid grid-cols-1 divide-y divide-surface-highest rounded-xl border border-surface-highest bg-surface-lowest sm:grid-cols-3 sm:divide-x sm:divide-y-0"
      >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-success" aria-hidden="true" />
            <span className="text-xs font-semibold text-on-surface-variant">Active projects</span>
          </div>
          <span className="font-headline text-[22px] font-bold tabular-nums text-on-surface">
            {summary.active}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-secondary" aria-hidden="true" />
            <span className="text-xs font-semibold text-on-surface-variant">Completed</span>
          </div>
          <span className="font-headline text-[22px] font-bold tabular-nums text-on-surface">
            {summary.completed}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-primary" aria-hidden="true" />
            <span className="text-xs font-semibold text-on-surface-variant">Total projects</span>
          </div>
          <span className="font-headline text-[22px] font-bold tabular-nums text-on-surface">
            {summary.total}
          </span>
        </div>
      </section>

      {/* Borderless filter toolbar directly on the workspace canvas */}
      <section
        aria-label="Quick filters"
        className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
      >
        <div
          role="tablist"
          aria-label="Project status"
          className="flex flex-wrap items-center gap-1"
        >
          {STATUS_FILTERS.map((filter) => {
            const active = statusFilter === filter.value
            return (
              <button
                key={filter.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleStatusChange(filter.value)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                  active
                    ? 'bg-primary-tint text-primary'
                    : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                }`}
              >
                {filter.label}
              </button>
            )
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void refreshProjects({ q: query, page: 1 })
          }}
          className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center lg:justify-end"
        >
          <div className="relative flex-1 lg:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects by title..."
              className="w-full rounded-lg border border-surface-highest bg-surface-lowest py-2 pl-9 pr-3 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by client"
            value={clientFilter}
            onChange={(e) => handleClientFilterChange(e.target.value)}
            className="rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none sm:w-48"
          >
            <option value="">All clients</option>
            {knownClients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.company ? `${client.name} (${client.company})` : client.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-sm font-medium text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
            >
              {loading ? 'Loading...' : 'Search'}
            </button>

            {hasActiveFilters ? (
              <button
                type="button"
                onClick={handleClearFilters}
                className="rounded-lg px-2.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:bg-surface-container hover:text-on-surface"
              >
                Clear
              </button>
            ) : null}
          </div>
        </form>
      </section>

      {error ? (
        <p className="rounded-lg border border-danger/20 bg-danger-container px-4 py-2.5 text-sm text-on-danger-container">
          {error}
        </p>
      ) : null}

      {/* 2-column client-context project cards */}
      {projects.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-surface-highest bg-surface-lowest px-6 py-14 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-surface-container text-on-surface-variant">
            <FolderOpen className="h-5 w-5" aria-hidden="true" />
          </div>
          {hasActiveFilters ? (
            <>
              <p className="font-headline text-[18px] font-bold text-on-surface">
                No matching projects
              </p>
              <p className="mt-1 max-w-sm text-sm text-on-surface-variant">
                No projects matched your current search or filter criteria.
              </p>
              <button
                type="button"
                onClick={handleClearFilters}
                className="mt-4 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-sm font-medium text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface"
              >
                Clear filters
              </button>
            </>
          ) : knownClients.length === 0 ? (
            <>
              <p className="font-headline text-[18px] font-bold text-on-surface">
                Create your first project
              </p>
              <p className="mt-1 max-w-sm text-sm text-on-surface-variant">
                Every project is linked to a client record. You can add your first client right
                inside the New project modal.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New project
                </button>
                <Link
                  href="/dashboard/clients"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface"
                >
                  Manage Clients
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="font-headline text-[18px] font-bold text-on-surface">No projects yet</p>
              <p className="mt-1 max-w-sm text-sm text-on-surface-variant">
                Create your first project to organize priced deliverable milestones and share a
                zero-login client portal.
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create your first project
              </button>
            </>
          )}
        </div>
      ) : (
        <section
          aria-label="Projects grid"
          className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2"
        >
          {projects.map((project) => {
            const statusStyle = STATUS_STYLES[project.status]
            return (
              <article
                key={project.id}
                className="flex h-full flex-col justify-between gap-6 rounded-xl border border-surface-highest bg-surface-lowest p-6 transition-colors duration-150 hover:border-outline-variant"
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container text-xs font-semibold text-on-surface-variant"
                      >
                        {getInitials(project.clientName)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-on-surface">
                          {project.clientName}
                        </p>
                        {project.clientCompany ? (
                          <p className="truncate text-[13px] text-on-surface-variant">
                            {project.clientCompany}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle.badge}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${statusStyle.dot}`}
                        aria-hidden="true"
                      />
                      {statusStyle.label}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1 pt-1">
                    <Link
                      href={`/dashboard/projects/${project.id}`}
                      className="font-headline text-[18px] font-bold leading-6 tracking-[-0.15px] text-on-surface transition-colors duration-150 hover:text-primary"
                    >
                      {project.title}
                    </Link>
                    {project.description ? (
                      <p className="line-clamp-2 text-sm text-on-surface-variant">
                        {project.description}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-medium tabular-nums text-on-surface">
                      {project.currency}
                    </span>
                    <span className="text-outline-variant" aria-hidden="true">
                      &middot;
                    </span>
                    <span className="text-[13px] tabular-nums text-on-surface-variant">
                      Created {formatShortDate(project.createdAt)}
                    </span>
                  </div>

                  <Link
                    href={`/dashboard/projects/${project.id}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary transition-colors duration-150 hover:bg-primary-tint"
                  >
                    Open
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            )
          })}
        </section>
      )}

      {projects.length > 0 && Math.ceil(total / PAGE_SIZE) > 1 ? (
        <div className="overflow-hidden rounded-xl border border-surface-highest bg-surface-lowest">
          <PaginationControls
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            loading={loading}
            borderTop={false}
            onPageChange={(nextPage) => {
              void refreshProjects({ page: nextPage })
            }}
          />
        </div>
      ) : null}

      {/* New project modal */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="new-project-modal-title"
            className="static m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-on-surface shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="new-project-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                New project
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor={creatingClient ? 'inline-client-name' : 'project-client'}
                    className="block text-xs font-semibold text-on-surface-variant"
                  >
                    Client *
                  </label>
                  {creatingClient ? (
                    knownClients.length > 0 ? (
                      <button
                        type="button"
                        disabled={savingClient}
                        onClick={() => {
                          setCreatingClient(false)
                          setNewClientError(null)
                        }}
                        className="text-xs font-semibold text-on-surface-variant hover:text-on-surface disabled:opacity-50"
                      >
                        Choose existing
                      </button>
                    ) : null
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingClient(true)
                        setNewClientError(null)
                        setInlineClientNotice(null)
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      Create client
                    </button>
                  )}
                </div>

                {creatingClient ? (
                  <div className="space-y-2.5 rounded-xl border border-surface-highest bg-surface-low p-3">
                    <p className="text-xs text-on-surface-variant">
                      {knownClients.length === 0
                        ? 'Add your first client without leaving this modal.'
                        : 'Create a new client and select them automatically.'}
                    </p>
                    <input
                      id="inline-client-name"
                      type="text"
                      maxLength={120}
                      value={newClientName}
                      onChange={(e) => {
                        setNewClientName(e.target.value)
                        if (newClientError) setNewClientError(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void handleCreateInlineClient()
                        }
                      }}
                      placeholder="Client name *"
                      aria-label="New client name"
                      className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                    />
                    <input
                      type="email"
                      maxLength={254}
                      value={newClientEmail}
                      onChange={(e) => {
                        setNewClientEmail(e.target.value)
                        if (newClientError) setNewClientError(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void handleCreateInlineClient()
                        }
                      }}
                      placeholder="client@company.com *"
                      aria-label="New client email"
                      className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                    />
                    <input
                      type="text"
                      maxLength={120}
                      value={newClientCompany}
                      onChange={(e) => setNewClientCompany(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void handleCreateInlineClient()
                        }
                      }}
                      placeholder="Company (optional)"
                      aria-label="New client company"
                      className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                    />
                    {newClientError ? (
                      <p role="alert" className="text-xs font-medium text-danger">
                        {newClientError}
                      </p>
                    ) : null}
                    <div className="flex justify-end gap-2 pt-0.5">
                      {knownClients.length > 0 ? (
                        <button
                          type="button"
                          disabled={savingClient}
                          onClick={() => {
                            setCreatingClient(false)
                            setNewClientError(null)
                          }}
                          className="rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={savingClient}
                        onClick={() => {
                          void handleCreateInlineClient()
                        }}
                        className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-container disabled:opacity-50"
                      >
                        {savingClient ? 'Adding...' : 'Save client'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-on-surface-variant"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={clientSearch}
                        onChange={(e) => void searchClients(e.target.value)}
                        placeholder="Filter clients by name or email…"
                        aria-label="Search clients"
                        className="w-full rounded-lg border border-surface-highest bg-surface-lowest py-1.5 pl-8 pr-3 text-xs text-on-surface focus:border-primary focus:outline-none"
                      />
                    </div>
                    <select
                      id="project-client"
                      required
                      disabled={searchingClients || clientOptions.length === 0}
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:opacity-60"
                    >
                      {clientOptions.length === 0 ? (
                        <option value="">No matching clients</option>
                      ) : (
                        clientOptions.map((client) => (
                          <option key={client.id} value={client.id}>
                            {client.company ? `${client.name} (${client.company})` : client.name}
                          </option>
                        ))
                      )}
                    </select>
                    {inlineClientNotice ? (
                      <p className="text-xs font-medium text-success">{inlineClientNotice}</p>
                    ) : null}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="project-title"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Project title *
                </label>
                <input
                  id="project-title"
                  type="text"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Brand Refresh & Web Build"
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="project-currency"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Currency *
                </label>
                <select
                  id="project-currency"
                  required
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                >
                  {CurrencyCodeSchema.options.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-on-surface-variant">
                  Defaults from workspace settings and is locked after project creation.
                </p>
              </div>

              <div>
                <label
                  htmlFor="project-description"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Description
                </label>
                <textarea
                  id="project-description"
                  rows={3}
                  maxLength={4000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional scope summary or engagement notes..."
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
              </div>

              {formError ? (
                <p className="rounded-lg border border-danger/20 bg-danger-container px-3 py-2 text-xs text-on-danger-container">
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
                  disabled={
                    saving ||
                    savingClient ||
                    creatingClient ||
                    clientOptions.length === 0 ||
                    !clientId
                  }
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
                >
                  {saving ? 'Creating...' : 'Create project'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}
    </div>
  )
}
