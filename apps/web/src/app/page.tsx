import { HeroDemoPlayer } from '@/components/hero-demo-player'
import { HexLogo } from '@/components/hex-logo'
import { ScopeRoiCalculator } from '@/components/scope-roi-calculator'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  Hexagon,
  ReceiptText,
  Share2,
} from 'lucide-react'
import Link from 'next/link'

const STUDIO_FEATURES = [
  'Unlimited active projects & team invites',
  'Zero-login client portal & SOW importer',
  '30-second change orders & signed PDF receipts',
  'Stripe Connect (0% Hex fee) + ACH tracking',
  'Team collaboration (Owner / Admin / Member RBAC)',
  'Balanced ledger & accountant-ready CSV export',
]

const AGENCY_FEATURES = [
  'Everything in Studio, plus:',
  'Deposit invoices & baseline scope lock',
  'Custom portal domain (portal.agency.com)',
  'Email OTP on high-value approvals',
  'Xero & QuickBooks sync',
  'Priority support & onboarding',
]

const ENTERPRISE_FEATURES = [
  'Everything in Agency, plus:',
  'Multi-workspace business units',
  'SAML SSO & custom audit retention',
  'NetSuite / ERP integrations',
  'Dedicated AWS deployment option',
  'Custom MSA, DPA & SLA terms',
]

const SALES_CONTACT_EMAIL =
  process.env.CONTACT_SALES_EMAIL?.trim() ||
  process.env.CONTACT_SUPPORT_EMAIL?.trim() ||
  'support@hex.local'

const FAQ_ITEMS = [
  {
    question: 'Does a passwordless sign-off hold up if a client disputes it?',
    answer:
      'Every milestone sign-off and change-order approval records the typed signer name, UTC timestamp, and immutable audit log behind a 256-bit unguessable link. If a link is ever forwarded, you can rotate it in one click.',
  },
  {
    question: 'Do you take a cut of my invoices? What about ACH or wire transfers?',
    answer:
      '0% platform fee—always. Card payments only pay standard Stripe processing fees. For $20k+ milestones paid via ACH or bank transfer, record them with a payment reference in one click.',
  },
  {
    question: 'Can PMs manage projects without accessing billing?',
    answer:
      'Yes. Workspace roles (Owner, Admin, Member) restrict issuing or voiding invoices, negative scope credits, and CSV exports to owners and admins.',
  },
  {
    question: 'Do I have to replace Slack, Figma, or Google Docs?',
    answer:
      'No. Keep collaborating wherever your team already works. Drop your Hex link only when a milestone is ready for sign-off or a client asks for an out-of-scope extra.',
  },
]

export default function HomePage() {
  return (
    <div className="min-h-screen bg-surface-low text-on-surface">
      <header className="sticky top-0 z-20 border-b border-outline-variant/50 bg-surface-lowest/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <HexLogo size={32} />
            <span className="font-headline text-[20px] font-bold leading-none tracking-[-0.025em] text-on-surface">
              Hex
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-on-surface-variant md:flex">
            <a href="#walkthrough" className="transition hover:text-primary">
              Walkthrough
            </a>
            <a href="#features" className="transition hover:text-primary">
              Features
            </a>
            <a href="#roi" className="transition hover:text-primary">
              ROI
            </a>
            <a href="#pricing" className="transition hover:text-primary">
              Pricing
            </a>
            <a href="#faq" className="transition hover:text-primary">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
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
          </div>
        </div>
      </header>

      {/* Architectural dot-grid hero backdrop */}
      <div
        id="walkthrough"
        className="scroll-mt-20 border-b border-outline-variant/40 bg-surface-low"
        style={{
          backgroundImage: 'radial-gradient(rgba(0, 52, 65, 0.08) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        <section className="mx-auto grid max-w-6xl gap-10 px-6 pt-8 pb-12 sm:pt-10 sm:pb-16 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6">
            <span className="inline-flex items-center gap-2 rounded-full bg-primary-tint px-3.5 py-1 text-xs font-semibold text-primary">
              <CheckCircle2 className="h-3.5 w-3.5" />
              For agencies &amp; studios
            </span>
            <h1 className="mt-5 font-headline text-4xl font-bold leading-[1.08] tracking-tight text-on-surface sm:text-5xl">
              Get milestones signed. Bill scope creep in 30 seconds.
            </h1>
            <p className="mt-4 max-w-lg text-base leading-relaxed text-on-surface-variant sm:text-lg">
              One client link for approvals, paid change orders, and instant Stripe invoices—no
              client passwords required.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-on-primary transition hover:bg-primary-container"
              >
                Start free
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/demo"
                className="rounded-lg border border-outline-variant/60 bg-surface-lowest px-5 py-2.5 text-sm font-medium text-on-surface transition hover:bg-surface"
              >
                Try interactive demo
              </Link>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-outline-variant/50 pt-5 text-xs font-medium text-on-surface-variant">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-primary" />
                No client logins
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-primary" />
                Instant Stripe billing
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-primary" />
                Accountant-ready
              </span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-2xl shadow-[0_20px_50px_-24px_rgba(0,52,65,0.32)] ring-1 ring-primary/10">
              <HeroDemoPlayer />
            </div>
          </div>
        </section>
      </div>

      <main className="mx-auto max-w-6xl space-y-16 px-6 py-16">
        {/* Asymmetric Editorial Bento Grid */}
        <section id="features" className="scroll-mt-24">
          <div className="mb-8">
            <p className="font-mono text-xs font-medium uppercase tracking-wider text-primary">
              How it works
            </p>
            <h2 className="mt-2 font-headline text-3xl font-bold tracking-tight text-on-surface">
              From client approval to paid invoice—automatically.
            </h2>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Card 1: Deep Petrol Zero-Login Portal */}
            <div className="relative flex flex-col justify-between overflow-hidden rounded-3xl bg-primary p-7 text-on-primary ring-1 ring-inset ring-white/10 lg:col-span-7">
              <Hexagon
                aria-hidden="true"
                strokeWidth={1}
                className="pointer-events-none absolute -right-10 -bottom-10 h-56 w-56 text-white/[0.05]"
              />
              <div className="relative z-10">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/12 text-on-primary">
                    <Share2 className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-xs font-semibold text-on-primary/55">01</span>
                </div>
                <h3 className="mt-5 font-headline text-2xl font-bold tracking-tight">
                  One Link. Zero Client Logins.
                </h3>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-on-primary/80">
                  Share a branded project link where clients approve work and pay invoices in one
                  click.
                </p>
              </div>

              <div className="relative z-10 mt-7 rounded-2xl border border-white/15 bg-white/8 p-4 backdrop-blur-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/12 pb-3">
                  <span className="font-mono text-[11px] text-on-primary/75">hex.app/p/••••••</span>
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium">
                    No passwords
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">Milestone 02 · Homepage Prototype</p>
                    <p className="mt-0.5 text-xs text-on-primary/70">
                      Approved by Jane · Tue 2:14 PM
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success-container px-3 py-1 text-xs font-semibold text-on-success-container">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Signed off
                  </span>
                </div>
              </div>
            </div>

            {/* Card 2: 30-Second Change Orders */}
            <div className="flex flex-col justify-between rounded-3xl border border-outline-variant/60 bg-surface-lowest p-7 lg:col-span-5">
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-tint text-primary">
                    <FileCheck2 className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-xs font-semibold text-outline">02</span>
                </div>
                <h3 className="mt-5 font-headline text-xl font-bold text-on-surface">
                  30-Second Change Orders
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-on-surface-variant">
                  Price extra requests and timeline shifts upfront. Clients approve before you start
                  work.
                </p>
              </div>

              <div className="mt-7 rounded-2xl border border-outline-variant/50 bg-surface p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-on-surface">Extra Landing Page</p>
                  <span className="rounded-full bg-success-container px-2.5 py-0.5 text-[11px] font-semibold text-on-success-container">
                    Approved
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-xs font-semibold">
                  <span className="rounded-md bg-primary-tint px-2.5 py-1 text-primary">
                    +$1,200
                  </span>
                  <span className="rounded-md bg-surface-container px-2.5 py-1 text-on-surface-variant">
                    +3 days
                  </span>
                </div>
              </div>
            </div>

            {/* Card 3: Instant Triggered Invoicing */}
            <div className="flex flex-col justify-between rounded-3xl border border-outline-variant/60 bg-surface-lowest p-7 lg:col-span-5">
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-tint text-primary">
                    <ReceiptText className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-xs font-semibold text-outline">03</span>
                </div>
                <h3 className="mt-5 font-headline text-xl font-bold text-on-surface">
                  Instant Triggered Invoicing
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-on-surface-variant">
                  Turn approved milestones and extras into Stripe-ready invoices—with zero
                  double-billing and clean CSV exports.
                </p>
              </div>

              <div className="mt-7 rounded-2xl border border-outline-variant/50 bg-surface p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-on-surface">
                    Invoice #INV-0001
                  </span>
                  <span className="rounded-full bg-success-container px-2.5 py-0.5 text-[11px] font-semibold text-on-success-container">
                    Paid via Stripe
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-outline-variant/40 pt-2.5">
                  <span className="font-mono text-sm font-bold tabular-nums text-on-surface">
                    $6,270
                  </span>
                  <span className="font-mono text-[11px] text-outline">Synced to ledger</span>
                </div>
              </div>
            </div>

            {/* Card 4: Visual Slack Chaos -> Paid Change Order */}
            <div className="flex flex-col justify-between rounded-3xl border border-outline-variant/60 bg-surface-lowest p-7 lg:col-span-7">
              <div>
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-outline">
                  The difference
                </p>
                <h3 className="mt-2 font-headline text-xl font-bold text-on-surface">
                  Turn &ldquo;quick tweaks&rdquo; into approved revenue.
                </h3>
              </div>

              <div className="mt-6 grid items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
                {/* Faded Slack snippet */}
                <div className="rounded-2xl border border-outline-variant/40 bg-surface p-4 opacity-90">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-outline">
                    <span className="font-semibold text-on-surface-variant">Sarah · Client</span>
                    <span className="font-mono">Slack · 4:42 PM</span>
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-on-surface-variant">
                    &ldquo;Hey! Could you also add a pricing page before Friday?&rdquo;
                  </p>
                  <div className="mt-3.5">
                    <span className="inline-flex rounded-full bg-warning-container px-2.5 py-0.5 text-[11px] font-semibold text-on-warning-container">
                      Unbilled scope
                    </span>
                  </div>
                </div>

                {/* Connector arrow */}
                <div className="flex justify-center">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
                    <ArrowRight className="h-4 w-4 rotate-90 sm:rotate-0" aria-hidden="true" />
                  </span>
                </div>

                {/* Crisp Hex change-order card */}
                <div className="rounded-2xl border border-primary/20 bg-primary-tint/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-on-surface">
                      CO-04 · Pricing Page
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2 py-0.5 text-[11px] font-semibold text-on-success-container">
                      <CheckCircle2 className="h-3 w-3" />
                      Approved
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-xs font-semibold">
                    <span className="rounded-md bg-surface-lowest px-2.5 py-1 text-primary">
                      +$1,200
                    </span>
                    <span className="rounded-md bg-surface-lowest px-2.5 py-1 text-on-surface-variant">
                      +2 days
                    </span>
                  </div>
                  <p className="mt-3 text-[11px] font-medium text-on-surface-variant">
                    Auto-added to next invoice
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Scope-Creep ROI Calculator */}
        <section id="roi" className="scroll-mt-24">
          <ScopeRoiCalculator />
        </section>

        {/* Transparent 3-Tier Pricing */}
        <section id="pricing" className="scroll-mt-24">
          <div className="mb-8 max-w-2xl">
            <p className="font-mono text-xs font-medium uppercase tracking-wider text-primary">
              Pricing
            </p>
            <h2 className="mt-2 font-headline text-3xl font-bold tracking-tight text-on-surface">
              Built to scale from studio to consultancy.
            </h2>
            <p className="mt-2 text-sm text-on-surface-variant">
              Flat workspace pricing and 0% Hex fee on your invoices — one saved change order pays
              for the year.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {/* Studio Plan (Live) */}
            <div className="flex flex-col justify-between rounded-3xl border border-primary/40 bg-surface-lowest p-7 ring-1 ring-primary/15">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-headline text-xl font-bold text-on-surface">Studio</h3>
                  <span className="rounded-full bg-primary-tint px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                    Founding rate
                  </span>
                </div>
                <p className="mt-4 flex flex-wrap items-baseline gap-1.5">
                  <span className="font-mono text-4xl font-bold tracking-tight tabular-nums text-on-surface">
                    $49
                  </span>
                  <span className="text-sm text-outline">/ mo</span>
                  <span className="text-xs text-on-surface-variant line-through">$79</span>
                </p>
                <p className="mt-2 text-sm text-on-surface-variant">
                  For 1–10 person studios ready to stop losing margin to scope creep.
                </p>

                <ul className="mt-6 space-y-3 border-t border-outline-variant/40 pt-6 text-sm text-on-surface">
                  {STUDIO_FEATURES.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8 space-y-2">
                <Link
                  href="/signup"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary transition hover:bg-primary-container"
                >
                  Start 14-day free trial
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <p className="text-center text-xs text-on-surface-variant">
                  No credit card required · 5 active projects on trial
                </p>
              </div>
            </div>

            {/* Agency Plan (Coming soon) */}
            <div className="flex flex-col justify-between rounded-3xl border border-outline-variant/60 bg-surface-lowest p-7">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-headline text-xl font-bold text-on-surface">Agency</h3>
                  <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-[11px] font-semibold text-on-surface-variant">
                    Coming soon
                  </span>
                </div>
                <p className="mt-4 flex items-baseline gap-1.5">
                  <span className="font-mono text-4xl font-bold tracking-tight tabular-nums text-on-surface">
                    $149
                  </span>
                  <span className="text-sm text-outline">/ mo · flat</span>
                </p>
                <p className="mt-2 text-sm text-on-surface-variant">
                  For 10–40 person agencies managing larger retainers and client approvals.
                </p>

                <ul className="mt-6 space-y-3 border-t border-outline-variant/40 pt-6 text-sm text-on-surface-variant">
                  {AGENCY_FEATURES.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8 space-y-2">
                <a
                  href={`mailto:${SALES_CONTACT_EMAIL}?subject=${encodeURIComponent('Hex Agency Waitlist')}`}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-outline-variant/70 bg-surface-lowest px-4 py-2.5 text-sm font-semibold text-on-surface transition hover:bg-surface"
                >
                  Join waitlist
                </a>
                <p className="text-center text-xs text-on-surface-variant">
                  Rolling out with founding design partners
                </p>
              </div>
            </div>

            {/* Enterprise Plan (Custom) */}
            <div className="flex flex-col justify-between rounded-3xl border border-outline-variant/60 bg-surface-lowest p-7">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-headline text-xl font-bold text-on-surface">Enterprise</h3>
                  <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-[11px] font-semibold text-on-surface-variant">
                    Pilot
                  </span>
                </div>
                <p className="mt-4 flex items-baseline gap-1.5">
                  <span className="font-mono text-4xl font-bold tracking-tight text-on-surface">
                    Custom
                  </span>
                  <span className="text-sm text-outline">annual billing</span>
                </p>
                <p className="mt-2 text-sm text-on-surface-variant">
                  For 50–250+ person consultancies &amp; IT firms with procurement needs.
                </p>

                <ul className="mt-6 space-y-3 border-t border-outline-variant/40 pt-6 text-sm text-on-surface-variant">
                  {ENTERPRISE_FEATURES.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8 space-y-2">
                <a
                  href={`mailto:${SALES_CONTACT_EMAIL}?subject=${encodeURIComponent('Hex Enterprise Pilot Inquiry')}`}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-outline-variant/70 bg-surface-lowest px-4 py-2.5 text-sm font-semibold text-on-surface transition hover:bg-surface"
                >
                  Talk to us
                </a>
                <p className="text-center text-xs text-on-surface-variant">
                  Tailored rollout, security review &amp; PO billing
                </p>
              </div>
            </div>
          </div>

          <p className="mt-4 text-center text-xs text-on-surface-variant">
            14-day free trial on Studio · 0% Hex platform fee on all plans · Agency &amp; Enterprise
            capabilities are delivered with pilot partners.
          </p>
        </section>

        {/* Compact Buyer FAQ */}
        <section id="faq" className="scroll-mt-24">
          <div className="mb-8">
            <p className="font-mono text-xs font-medium uppercase tracking-wider text-primary">
              FAQ
            </p>
            <h2 className="mt-2 font-headline text-3xl font-bold tracking-tight text-on-surface">
              Common questions
            </h2>
          </div>

          <div className="divide-y divide-outline-variant/40 rounded-3xl border border-outline-variant/60 bg-surface-lowest">
            {FAQ_ITEMS.map((item, idx) => (
              <details key={item.question} open={idx === 0} className="group px-6 py-5 sm:px-7">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-headline text-base font-bold text-on-surface marker:hidden [&::-webkit-details-marker]:hidden">
                  <span>{item.question}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-outline transition-transform duration-200 group-open:rotate-180"
                  />
                </summary>
                <p className="mt-3 max-w-3xl text-sm leading-relaxed text-on-surface-variant">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>

        {/* Deep Petrol Closing CTA Band */}
        <section className="relative overflow-hidden rounded-3xl bg-primary px-8 py-12 text-center text-on-primary ring-1 ring-inset ring-white/10 sm:px-12 sm:py-16">
          <Hexagon
            aria-hidden="true"
            strokeWidth={1}
            className="pointer-events-none absolute -right-10 -bottom-10 h-56 w-56 text-white/[0.05]"
          />
          <div className="relative z-10">
            <h2 className="mx-auto max-w-xl font-headline text-3xl font-bold tracking-tight sm:text-4xl">
              Stop chasing approvals in email.
            </h2>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-on-primary/80 sm:text-base">
              Launch your first client portal in under 2 minutes.
            </p>
            <div className="mt-7 flex justify-center">
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 rounded-lg bg-surface-lowest px-6 py-2.5 text-sm font-semibold text-primary transition hover:bg-primary-tint"
              >
                Start free
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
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
              Start free
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
