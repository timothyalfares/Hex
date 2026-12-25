import { HexLogo } from '@/components/hex-logo'
import { ArrowLeft } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Terms of Service — Hex',
}

function getTermsSections() {
  const contactEmail = process.env.CONTACT_SUPPORT_EMAIL?.trim() || 'support@hex.local'
  return [
    {
      title: '1. Account & Workspace Responsibility',
      body: 'You are responsible for maintaining the confidentiality of your account credentials and for all activity conducted within your workspace. Only authorized team members should be granted owner, admin, or member roles.',
    },
    {
      title: '2. Client Portal & Approvals',
      body: 'Client portal links (/p/[token]) grant bearer access to view project milestones, change orders, and non-draft invoices. Treat portal links as confidential, share them only with intended client recipients, and rotate tokens immediately if a link is exposed.',
    },
    {
      title: '3. Billing & Stripe Payments',
      body: 'Invoices generated in Hex represent agreements between your agency and your client. Online card payments are processed via Stripe; Hex stores payment references and double-entry ledger records but never stores raw card numbers.',
    },
    {
      title: '4. Acceptable Use',
      body: 'You may not use Hex for unlawful billing, spam, phishing, unauthorized access attempts, or interfering with platform availability. Rate limits and automated abuse controls apply to unauthenticated portal and authentication routes.',
    },
    {
      title: '5. Limitation of Liability',
      body: 'Hex is provided on an "as is" and "as available" basis without warranties of uninterrupted operation. To the fullest extent permitted by law, Hex is not liable for indirect, incidental, or consequential damages arising from your use of the service.',
    },
    {
      title: '6. Contact',
      body: `For questions regarding these Terms of Service, contact ${contactEmail} or your workspace administrator.`,
    },
  ]
}

export default function TermsPage() {
  const sections = getTermsSections()
  return (
    <div className="min-h-screen bg-surface-low text-on-surface">
      <header className="border-b border-outline-variant/60 bg-surface-lowest">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <HexLogo size={32} />
            <span className="font-headline text-base font-bold text-on-surface">Hex</span>
          </Link>
          <div className="flex items-center gap-4 text-xs font-medium text-on-surface-variant">
            <Link href="/privacy" className="transition hover:text-primary">
              Privacy Policy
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
            Terms of Service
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
