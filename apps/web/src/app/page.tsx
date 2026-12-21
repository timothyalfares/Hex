import { CheckCircle2, FileText, Hexagon, Layers, Lock, ShieldCheck } from 'lucide-react'
import Link from 'next/link'

const PILLARS = [
  {
    icon: Lock,
    title: 'Multi-Tenant by Default',
    description:
      'Better Auth organization plugin with explicit organizationId scoping across every domain table.',
  },
  {
    icon: ShieldCheck,
    title: 'FinTech-Grade Core',
    description:
      'Integer minor-unit money math, basis-point tax calculation, idempotent payments, and append-only ledger & audit log.',
  },
  {
    icon: Layers,
    title: 'AWS-Decoupled Adapters',
    description:
      'Storage, email, and job queues run behind @hex/core ports locally today and swap cleanly to S3, SES, and SQS later.',
  },
  {
    icon: FileText,
    title: 'AI-First Spec Workflow',
    description:
      'AGENTS.md invariants, ADRs, spec templates, strict TypeScript, Biome, Vitest, and CI quality gates.',
  },
]

const ROADMAP = [
  {
    phase: 'Phase 0',
    title: 'Foundation & Guardrails',
    detail: 'Monorepo, Drizzle schema, Better Auth base, Hono API, adapters, CI.',
    status: 'Ready',
  },
  {
    phase: 'Phase 1',
    title: 'Core Client Hub MVP',
    detail: 'Workspace onboarding, clients, bookings, proposals, invoices, PDF, Stripe, portal.',
    status: 'Next',
  },
  {
    phase: 'Phase 2',
    title: 'Milestones & Change Orders',
    detail: 'Deliverable sign-offs, scope-creep change orders, automated queue reminders.',
    status: 'Planned',
  },
  {
    phase: 'Phase 3',
    title: 'AWS Production Stack',
    detail: 'RDS Postgres, S3, SQS, SES, Secrets Manager via CDK or SST v3.',
    status: 'Planned',
  },
]

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-16">
      <header className="mb-14 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Hexagon className="h-5 w-5" />
          </div>
          <div>
            <p className="text-lg font-semibold tracking-tight text-slate-900">Hex</p>
            <p className="text-xs text-slate-500">Client Hub &amp; Billing Platform</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Phase 0 Complete
        </span>
      </header>

      <section className="mb-14">
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
          Built simple locally. Ready to scale on AWS.
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
          A HoneyBook-style client portal for bookings, proposals, and invoices—designed from day
          one for deliverable milestones, scope-creep change orders, and clean financial invariants.
        </p>
        <div className="mt-6 flex flex-wrap gap-3 text-xs font-medium text-slate-600">
          <Link
            href="/signup"
            className="rounded-lg bg-slate-900 px-4 py-2 text-white transition hover:bg-slate-800"
          >
            Get started
          </Link>
          <Link
            href="/login"
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 transition hover:border-slate-300 hover:text-slate-900"
          >
            Sign in
          </Link>
          <Link
            href="/dashboard/clients"
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 transition hover:border-slate-300 hover:text-slate-900"
          >
            Dashboard
          </Link>
          <a
            href="/api/health"
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 transition hover:border-slate-300 hover:text-slate-900"
          >
            GET /api/health
          </a>
        </div>
      </section>

      <section className="mb-14 grid gap-4 sm:grid-cols-2">
        {PILLARS.map(({ icon: Icon, title, description }) => (
          <div key={title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Icon className="h-4.5 w-4.5" />
            </div>
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{description}</p>
          </div>
        ))}
      </section>

      <section>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-slate-500">
          Delivery Roadmap
        </h2>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {ROADMAP.map((item, idx) => (
            <div
              key={item.phase}
              className={`flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between ${
                idx > 0 ? 'border-t border-slate-100' : ''
              }`}
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  <span className="mr-2 font-mono text-xs text-slate-400">{item.phase}</span>
                  {item.title}
                </p>
                <p className="mt-0.5 text-sm text-slate-600">{item.detail}</p>
              </div>
              <span
                className={`w-fit rounded-full px-2.5 py-1 text-xs font-medium ${
                  item.status === 'Ready'
                    ? 'bg-emerald-50 text-emerald-700'
                    : item.status === 'Next'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {item.status}
              </span>
            </div>
          ))}
        </div>
      </section>
    </main>
  )
}
