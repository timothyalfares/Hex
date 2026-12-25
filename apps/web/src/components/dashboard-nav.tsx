'use client'

import { HexLogo } from '@/components/hex-logo'
import { StudioLogoMark } from '@/components/studio-logo-mark'
import { authClient } from '@/lib/auth-client'
import {
  ChevronsUpDown,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Receipt,
  Settings,
  Users,
  X,
} from 'lucide-react'
import Link, { useLinkStatus } from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'

interface OrgOption {
  id: string
  name: string
  slug: string
  logo?: string | null
}

interface DashboardNavProps {
  activeOrg: OrgOption
  organizations: OrgOption[]
  userName?: string | null
  userEmail: string
}

function getInitial(value: string): string {
  return value.trim().charAt(0).toUpperCase() || 'H'
}

function NavLinkPendingIndicator() {
  const { pending } = useLinkStatus()
  if (!pending) return null
  return (
    <Loader2
      className="ml-auto h-3.5 w-3.5 shrink-0 animate-spin text-primary"
      aria-hidden="true"
    />
  )
}

export function DashboardNav({ activeOrg, organizations, userName, userEmail }: DashboardNavProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [switching, setSwitching] = useState(false)
  const [switchError, setSwitchError] = useState<string | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const displayName = userName?.trim() || 'Studio Lead'

  async function handleSwitchOrg(organizationId: string) {
    if (organizationId === activeOrg.id) return
    setSwitching(true)
    setSwitchError(null)
    try {
      const result = await authClient.organization.setActive({ organizationId })
      if (result.error) {
        setSwitchError(result.error.message ?? 'Could not switch workspace.')
        return
      }
      // Avoid 404s when switching workspaces while viewing an entity detail URL.
      if (/^\/dashboard\/(projects|invoices)\/[^/]+/.test(pathname)) {
        router.push(
          pathname.startsWith('/dashboard/invoices/')
            ? '/dashboard/invoices'
            : '/dashboard/projects',
        )
      }
      router.refresh()
    } catch {
      setSwitchError('Could not switch workspace.')
    } finally {
      setSwitching(false)
    }
  }

  async function handleSignOut() {
    await authClient.signOut()
    router.push('/login')
    router.refresh()
  }

  const navItems = [
    { href: '/dashboard', label: 'Overview', icon: LayoutDashboard, exact: true },
    { href: '/dashboard/projects', label: 'Projects', icon: FolderOpen, exact: false },
    { href: '/dashboard/invoices', label: 'Invoices', icon: Receipt, exact: false },
    { href: '/dashboard/clients', label: 'Clients', icon: Users, exact: false },
    { href: '/dashboard/settings', label: 'Settings', icon: Settings, exact: false },
  ]

  const workspaceSwitcher = (
    <div className="relative rounded-lg bg-surface-low transition-colors duration-150 hover:bg-surface-container">
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <StudioLogoMark
            logo={activeOrg.logo}
            name={activeOrg.name}
            size="sm"
            fallback={
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-primary text-xs font-semibold text-on-primary"
              >
                {getInitial(activeOrg.name)}
              </span>
            }
          />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-on-surface">{activeOrg.name}</p>
            <p className="truncate text-[12px] text-on-surface-variant">Agency workspace</p>
          </div>
        </div>
        {organizations.length > 1 ? (
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
        ) : null}
      </div>

      {organizations.length > 1 ? (
        <select
          aria-label="Switch workspace"
          disabled={switching}
          value={activeOrg.id}
          onChange={(e) => handleSwitchOrg(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        >
          {organizations.map((org) => (
            <option key={org.id} value={org.id}>
              {org.name}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  )

  const navLinks = (
    <nav aria-label="Workspace navigation" className="flex flex-col gap-1">
      {navItems.map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname.startsWith(href)
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            onClick={() => setMobileMenuOpen(false)}
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors duration-150 ${
              active
                ? 'bg-primary-tint font-semibold text-primary'
                : 'font-medium text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {label}
            <NavLinkPendingIndicator />
          </Link>
        )
      })}
    </nav>
  )

  const accountFooter = (
    <div className="flex flex-col gap-2 border-t border-surface-highest pt-4">
      <div className="flex items-center gap-2.5 px-1">
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container text-xs font-semibold text-on-surface-variant"
        >
          {getInitial(displayName)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-on-surface">{displayName}</p>
          <p className="truncate text-[12px] text-on-surface-variant">{userEmail}</p>
        </div>
      </div>

      <button
        type="button"
        onClick={handleSignOut}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:bg-surface-container hover:text-on-surface"
      >
        <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Sign out
      </button>
    </div>
  )

  return (
    <>
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 border-b border-surface-highest bg-surface md:hidden print:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <HexLogo />
            <span className="font-headline text-[18px] font-bold tracking-[-0.15px] text-on-surface">
              Hex
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label="Toggle navigation menu"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenuOpen ? (
          <div className="space-y-4 border-t border-surface-highest bg-surface px-4 py-4">
            {workspaceSwitcher}
            {navLinks}
            {accountFooter}
          </div>
        ) : null}
      </header>

      {/* Desktop left operational sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col justify-between border-r border-surface-highest bg-surface p-4 md:flex print:hidden">
        <div className="flex flex-col gap-6">
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 rounded-lg px-2 pt-1 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <HexLogo />
            <span className="font-headline text-[18px] font-bold tracking-[-0.15px] text-on-surface">
              Hex
            </span>
          </Link>

          {workspaceSwitcher}
          {switchError ? (
            <p
              role="alert"
              className="rounded-lg bg-danger-container px-2.5 py-1.5 text-xs font-medium text-on-danger-container"
            >
              {switchError}
            </p>
          ) : null}
          {navLinks}
        </div>

        {accountFooter}
      </aside>
    </>
  )
}
