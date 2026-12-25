# Hex Architecture

## Overview

Hex is a **Milestone Sign-Off, Scope-Creep Change-Order & Triggered Billing** platform (with a zero-login branded client portal `/p/[token]`) organized as an AWS-decoupled full-stack TypeScript monorepo. See [ADR-0003](./adr/0003-milestone-change-order-wedge.md) for the v1 wedge decision, [product-feedback.md](./product-feedback.md) for advisor/buyer feedback logs, [tech-stack.md](./tech-stack.md) for per-tool comparisons, and [tooling.md](./tooling.md) for Biome/TypeScript/Turborepo/Docker details.

## Monorepo Layout

```text
Hex/
├── apps/
│   ├── web/               # Next.js 15 App Router (UI, Hono API at /api/*, Better Auth at /api/auth/*)
│   └── worker/            # Background job consumer (emails, reminders, webhook retries)
├── packages/
│   ├── core/              # Pure domain types, minor-unit money math, state machines, Zod schemas, Ports
│   ├── db/                # Drizzle ORM schema, migrations, lazy DB factory
│   └── adapters/          # Concrete implementations of core Ports (local now, AWS later)
├── .agents/
│   └── skills/            # On-demand AI runbooks (vertical-slice, db-migration, security-audit, finops-review, new-adapter)
├── docs/
│   ├── architecture.md    # Living system architecture
│   ├── product-feedback.md # Advisor/buyer feedback sessions & improvement backlog
│   ├── tech-stack.md      # Technology choices, comparisons & trade-offs
│   ├── tooling.md         # Biome rules, TypeScript, Turborepo & Docker Compose guide
│   ├── adr/               # Architecture Decision Records
│   └── specs/             # Feature specs written before each vertical slice
├── docker-compose.yml     # Local PostgreSQL 16 + Mailpit
└── AGENTS.md              # Engineering invariants for AI coding sessions
```

## Package Dependency Rules

- `packages/core` depends only on `zod`. No database, HTTP, React, or filesystem imports.
- `packages/db` depends on `packages/core`, `drizzle-orm`, and `postgres`.
- `packages/adapters` depends on `packages/core` and concrete driver libraries (`nodemailer`, future AWS SDKs).
- `apps/web` and `apps/worker` compose the packages and stay thin.

## Local → Zero-AWS MVP → AWS Adapter Mapping

| Capability | Port (`@hex/core/ports`) | Local / Phase 0–1 | Zero-AWS MVP Launch (Slice 5) | AWS Production (Phase 3, Optional) |
| :--- | :--- | :--- | :--- | :--- |
| Database | Drizzle (`@hex/db`) | Docker PostgreSQL 16 | Neon / Railway PostgreSQL 16 | Amazon RDS / Aurora PostgreSQL |
| App Compute | Next.js + Hono | Local dev server | Vercel (or Railway) — single `apps/web` deploy (no `apps/worker`) | ECS / Lambda / SST v3 |
| Object Storage | `StoragePort` | `LocalStorageAdapter` (disk) | `VercelBlobStorageAdapter` (studio logos, Spec 011) | `S3StorageAdapter` (Amazon S3) |
| Email | `EmailPort` | `SmtpEmailAdapter` (Mailpit) / `ConsoleEmailAdapter` | `ResendEmailAdapter` (Resend) | `SesEmailAdapter` (Amazon SES) |
| Job Queue | `QueuePort` | `InMemoryQueueAdapter` | Deferred (inline / Next.js `after()` in MVP) | `SqsQueueAdapter` (Amazon SQS) |
| Payments | Stripe SDK (Phase 1) | Stripe test mode + webhooks | Stripe Checkout + signed webhooks | Stripe live mode + webhook verification |
| Safety & Secrets | Env config | `.env` | Platform env vars + Upstash Redis rate limiting + Sentry | AWS Secrets Manager / SSM + WAF |

## Domain Model Summary

- **Tenant & Auth:** `user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`
- **CRM & Projects:** `client`, `project` (with unique `portalToken`), `milestone` *(Phase 1 Slice 2 — Done)*, `change_order` *(Phase 1 Slice 3 — Done)*
- **Scheduling (Dormant until Phase 4):** `event_type`, `availability_rule`, `booking` (unique active slot protection + optional deposit invoice)
- **Commercials & Financial Core:** `workspace_settings`, `proposal`, `proposal_item`, `invoice`, `invoice_item`, `payment` (idempotent), `ledger_entry` (append-only), `audit_log` (append-only)

## Roadmap

- **Phase 0 *(Done)*:** Foundation, monorepo, tooling, schema, Better Auth base, Hono API, CI, AI workflow docs.
- **Phase 1 (Milestone & Change-Order Wedge — Launchable Zero-AWS MVP):**
  - *Slice 1 (Done):* Auth, Workspace Settings & Client Directory
  - *Slice 2 (Done):* Projects, Deliverable Milestones & Zero-Login Branded Client Portal (`/p/[token]`)
  - *Slice 3 (Done):* 30-Second Scope-Creep Change Orders (price/days delta, client approve/decline, audit trail)
  - *Slice 4 (Done):* Triggered Milestone & Change-Order Invoicing, Stripe Checkout, Double-Entry Ledger, CSV & Print-to-PDF Export
  - *Slice 5 (Done — Zero-AWS MVP Launch Readiness):* `ResendEmailAdapter`, `InMemoryRateLimitAdapter` / `UpstashRateLimitAdapter`, best-effort transactional email hooks, `/api/public/portal/*` & `/api/auth/*` rate limiting, Hex Studio landing/auth/legal pages, `/api/health?check=db`, `docs/deploy-mvp.md`
- **Stage 2 (Beta → Paid Production Readiness):**
  - *Slice 6 (Done):* Client-ready invoices & studio legal/remittance profile (legal name, ABN/Tax ID, address, payment terms, EFT/bank details, clickable client portal invoice/PDF view, linked project invoices list)
  - *Slice 7 (Done):* Team invites & workspace role management UI (`Owner` / `Admin` / `Member`, `sendInvitationEmail` hook, `/accept-invite` — zero DB migration)
  - *Slice 8 (Done):* Password recovery (`/forgot-password`, `/reset-password` — zero DB migration)
  - *Slice 9 (Done):* 14-day free trial, Tier 1 anti-abuse guardrails (email verification gate, 1-trial-org cap, outbound email quotas) & Stripe Subscriptions (`$49/mo` Studio plan + Customer Portal)
  - *Tier 2 Polish:* Remaining AppSec follow-ups (`M-1`, `M-2`, `M-4`, `L-6`), clickable `/demo` sample client portal, studio logo upload, Turnstile/disposable-email blocklist if needed
  - *Slice 10 (Post-Beta):* Per-agency Stripe Connect Express payouts
- **Phase 2 (Expand Upstream — Day-1 Sign-Off Loop):**
  - *Slice 13 (Done):* One-click client reminder nudges (`PF-009` Part 1 — 24h durable cooldown, 60s lock, outbound quota, non-PII `audit_log`, zero DB migration)
  - *Slice 14 (Done):* Optional deliverable/preview links (`PF-009` Part 2 — `https://`-only URLs + auto-labeled external buttons on milestones, change orders & `/p/[token]`)
  - *Slice 15 (Done):* Signed approval & change-order PDF receipts (`PF-010` — branded print-to-PDF certificate on dashboard & `/p/[token]`, zero DB migration)
  - *Slice 16 (Done):* Live `/dashboard` Scope & Cash Overview (`PF-012` — auto-detected onboarding checklist, 4-card multi-currency KPIs, draft-invoice nudge, AR aging buckets, 3 capped action queues with inline reminders, zero DB migration)
  - *Slice 17 (Done):* Fast SOW-to-Milestone Importer (`PF-004` — deterministic browser-side CSV/TSV/markdown/pipe/bullet/multi-line parser, `BigInt` minor-unit math, summary-row auto-uncheck, duplicate-title warnings, atomic append-only bulk import, zero DB migration)
  - *Next Planned:* Reshaped Baseline Scope Lock + Deposit (`PF-011`), optional preview screenshot (`PF-013`), AI PDF/DOCX SOW drop (`PF-014` with `PF-008`), and durable `pg-boss` reminders.
- **Phase 3 (AWS Deployment — Optional Future):** Swap adapters to S3/SES/SQS, deploy RDS + compute + Secrets Manager via AWS CDK or SST v3.
- **Phase 4 (Optional Expansion):** Activate dormant booking/scheduling tables, AI change-order drafting (`packages/ai`), Xero/QuickBooks sync, and milestone escrow holds.
