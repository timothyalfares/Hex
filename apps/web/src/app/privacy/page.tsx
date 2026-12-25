import { HexLogo } from '@/components/hex-logo'
import { ArrowLeft } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Privacy Policy — Hex',
}

function getPrivacySections() {
  const contactEmail = process.env.CONTACT_PRIVACY_EMAIL?.trim() || 'privacy@hex.local'
  return [
    {
      title: '1. Data We Collect',
      body: 'We collect account details (name, work email, hashed password), workspace configuration (studio name, URL slug, billing currency), client contact records you enter, project milestones, change orders, invoices, payment references, and timestamped approval audit logs.',
    },
    {
      title: '2. How We Use Your Data',
      body: 'Your data is used strictly to operate Hex: authenticating workspace members, isolating multi-tenant records, rendering zero-login client portals, sending transactional milestone/change-order/invoice emails, processing payments, and maintaining immutable financial audit trails.',
    },
    {
      title: '3. Third-Party Subprocessors',
      body: 'Hex relies on vetted cloud infrastructure providers for application hosting, managed database storage, payment processing, transactional email delivery, and security rate limiting. Each provider processes only the data required to perform its role under appropriate confidentiality obligations.',
    },
    {
      title: '4. Data Retention & Security',
      body: 'Workspace data is strictly isolated per organization. Public client portal links use unguessable tokens, block search engine indexing, and enforce strict security headers. Financial records (invoices, payments, ledger entries) and approval audit logs are retained immutably for accounting integrity.',
    },
    {
      title: '5. Your Rights & Contact',
      body: `You may export invoice data via CSV or request workspace data updates by contacting your workspace owner or emailing ${contactEmail}.`,
    },
  ]
}

export default function PrivacyPage() {
  const sections = getPrivacySections()
  return (
    <div className="min-h-screen bg-surface-low text-on-surface">
      <header className="border-b border-outline-variant/60 bg-surface-lowest">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <HexLogo size={32} />
            <span className="font-headline text-base font-bold text-on-surface">Hex</span>
          </Link>
          <div className="flex items-center gap-4 text-xs font-medium text-on-surface-variant">
            <Link href="/terms" className="transition hover:text-primary">
              Terms of Service
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1 transition hover:text-on-surface"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Home
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-12">
        <article className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-8">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-outline">
            Legal
          </p>
          <h1 className="mt-2 font-headline text-3xl font-bold tracking-tight text-on-surface">
            Privacy Policy
          </h1>
          <p className="mt-2 text-sm text-outline">Last updated: December 23, 2026</p>

          <div className="mt-8 space-y-6">
            {sections.map((section) => (
              <section key={section.title} className="border-t border-outline-variant/40 pt-5">
                <h2 className="font-headline text-base font-bold text-on-surface">
                  {section.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-on-surface-variant">
                  {section.body}
                </p>
              </section>
            ))}
          </div>
        </article>
      </main>
    </div>
  )
}
