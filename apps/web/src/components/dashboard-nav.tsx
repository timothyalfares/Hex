'use client'

import { authClient } from '@/lib/auth-client'
import { Hexagon, LogOut, Settings, Users } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'

interface OrgOption {
  id: string
  name: string
  slug: string
}

interface DashboardNavProps {
  activeOrg: OrgOption
  organizations: OrgOption[]
  userEmail: string
}

export function DashboardNav({ activeOrg, organizations, userEmail }: DashboardNavProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [switching, setSwitching] = useState(false)

  async function handleSwitchOrg(organizationId: string) {
    if (organizationId === activeOrg.id) return
    setSwitching(true)
    try {
      await authClient.organization.setActive({ organizationId })
      router.refresh()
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
    { href: '/dashboard/clients', label: 'Clients', icon: Users },
    { href: '/dashboard/settings', label: 'Settings', icon: Settings },
  ]

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
        <div className="flex items-center gap-6">
          <Link href="/dashboard/clients" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Hexagon className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold text-slate-900">Hex</span>
          </Link>

          <nav className="flex items-center gap-1">
            {navItems.map(({ href, label, icon: Icon }) => {
              const active = pathname.startsWith(href)
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'bg-slate-100 text-slate-900'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </Link>
              )
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {organizations.length > 1 ? (
            <select
              aria-label="Switch workspace"
              disabled={switching}
              value={activeOrg.id}
              onChange={(e) => handleSwitchOrg(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
              {activeOrg.name}
            </span>
          )}

          <span className="hidden text-xs text-slate-500 sm:inline">{userEmail}</span>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </header>
  )
}
