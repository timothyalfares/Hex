'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  { href: '/dashboard/settings', label: 'General', exact: true },
  { href: '/dashboard/settings/team', label: 'Team', exact: false },
  { href: '/dashboard/settings/billing', label: 'Billing', exact: false },
] as const

export function SettingsTabs() {
  const pathname = usePathname()

  return (
    <nav
      aria-label="Settings sections"
      className="flex items-center gap-1 border-b border-surface-highest"
    >
      {TABS.map((tab) => {
        const active = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href)
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={`-mb-px border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors ${
              active
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:border-outline-variant hover:text-on-surface'
            }`}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
