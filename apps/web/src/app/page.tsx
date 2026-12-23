import { ArrowRight, CheckCircle2, FileCheck2, Hexagon, ReceiptText, Share2 } from 'lucide-react'
import Link from 'next/link'

const PILLARS = [
  {
    icon: Share2,
    title: 'Zero-Login Client Portal',
    description:
      'Share a single branded /p/[token] link where clients review deliverables, sign off milestones, and pay invoices without creating an account.',
  },
  {
    icon: FileCheck2,
    title: '30-Second Change Orders',
    description:
      'Capture out-of-scope requests with exact price and timeline impact. Clients approve or decline online with a timestamped audit trail.',
  },
  {
    icon: ReceiptText,
    title: 'Triggered Billing & Ledger',
    description:
      'Convert signed-off milestones and approved change orders into numbered invoices with Stripe Checkout, double-entry ledger rows, and CSV export.',
  },
]

const STEPS = [
  {
    step: '01',
    title: 'Share portal link',
    detail: 'Create a project, outline milestones, and send one secure client portal URL.',
  },
  {
    step: '02',
    title: 'Collect sign-offs & scope approvals',
    detail: 'Clients approve deliverables and 30-second change orders with zero password friction.',
  },
  {
    step: '03',
    title: 'Trigger invoice & get paid',
    detail: 'Generate invoices directly from approved work and settle via Stripe or bank transfer.',
  },
]

export default function HomePage() {
  return (
    <div className="min-h-screen bg-surface-low text-on-surface">
      <header className="border-b border-outline-variant/60 bg-surface-lowest">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-on-primary">
              <Hexagon className="h-5 w-5" />
            </div>
            <div>
              <p className="font-headline text-base font-bold leading-none tracking-tight text-on-surface">
                Hex
              </p>
              <p className="mt-0.5 text-[11px] text-outline">Client Hub &amp; Billing</p>
            </div>
          </Link>

          <nav className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="rounded-lg px-3.5 py-2 text-sm font-medium text-on-surface-variant transition hover:bg-surface-low hover:text-on-surface"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary transition hover:bg-primary-container"
            >
              Start free
              <ArrowRight className="h-4 w-4" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-16 sm:py-24">
        <section className="max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full bg-primary-tint px-3.5 py-1 text-xs font-semibold text-primary">
            <CheckCircle2 className="h-3.5 w-3.5" />
            For agencies &amp; consulting studios
          </span>
          <h1 className="mt-6 font-headline text-4xl font-bold leading-[1.1] tracking-tight text-on-surface sm:text-5xl">
            Sign off milestones. Bill change orders in 30 seconds.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-on-surface-variant sm:text-lg">
            Hex replaces scattered email approvals and unpaid scope creep with one zero-login client
            portal, signed change orders, and Stripe-triggered double-entry invoicing.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-on-primary transition hover:bg-primary-container"
            >
              Create your studio
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="rounded-lg border border-outline-variant/60 bg-surface-lowest px-5 py-2.5 text-sm font-medium text-on-surface transition hover:bg-surface"
            >
              Sign in
            </Link>
            <Link
              href="/dashboard/projects"
              className="rounded-lg px-4 py-2.5 text-sm font-medium text-on-surface-variant transition hover:text-primary"
            >
              Open dashboard
            </Link>
          </div>
        </section>

        <section className="mt-16 grid gap-5 sm:grid-cols-3">
          {PILLARS.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6"
            >
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-primary-tint text-primary">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="font-headline text-base font-bold text-on-surface">{title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-on-surface-variant">{description}</p>
            </div>
          ))}
        </section>

        <section className="mt-16 rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6 sm:p-8">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-outline">
            How it works
          </p>
          <div className="mt-6 grid gap-6 sm:grid-cols-3">
            {STEPS.map(({ step, title, detail }) => (
              <div key={step} className="border-t border-outline-variant/60 pt-4">
                <span className="font-mono text-xs font-semibold text-primary">{step}</span>
                <h3 className="mt-1.5 font-headline text-base font-bold text-on-surface">
                  {title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-on-surface-variant">{detail}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-outline-variant/60 bg-surface-lowest">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-6 text-xs text-outline sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Hex. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/terms" className="transition hover:text-on-surface">
              Terms
            </Link>
            <Link href="/privacy" className="transition hover:text-on-surface">
              Privacy
            </Link>
            <Link href="/login" className="transition hover:text-on-surface">
              Sign in
            </Link>
            <Link href="/signup" className="transition hover:text-on-surface">
              Get started
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
