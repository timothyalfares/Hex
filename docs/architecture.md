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

## Local → AWS Adapter Mapping

| Capability | Port (`@hex/core/ports`) | Local / Phase 0–1 | AWS Production (Phase 3) |
| :--- | :--- | :--- | :--- |
| Database | Drizzle (`@hex/db`) | Docker PostgreSQL 16 | Amazon RDS / Aurora PostgreSQL |
| Object Storage | `StoragePort` | `LocalStorageAdapter` (disk) | `S3StorageAdapter` (Amazon S3) |
| Email | `EmailPort` | `SmtpEmailAdapter` (Mailpit) / `ConsoleEmailAdapter` | `SesEmailAdapter` (Amazon SES) |
| Job Queue | `QueuePort` | `InMemoryQueueAdapter` (Phase 2: `pg-boss`) | `SqsQueueAdapter` (Amazon SQS) |
| Payments | Stripe SDK (Phase 1) | Stripe test mode + webhooks | Stripe live mode + webhook verification |
| Secrets | Env config | `.env` | AWS Secrets Manager / SSM |

## Domain Model Summary

- **Tenant & Auth:** `user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`
- **CRM & Projects:** `client`, `project` (with unique `portalToken`), `milestone` *(Phase 1 Slice 2)*, `change_order` *(Phase 1 Slice 3)*
- **Scheduling (Dormant until Phase 4):** `event_type`, `availability_rule`, `booking` (unique active slot protection + optional deposit invoice)
- **Commercials & Financial Core:** `workspace_settings`, `proposal`, `proposal_item`, `invoice`, `invoice_item`, `payment` (idempotent), `ledger_entry` (append-only), `audit_log` (append-only)

## Roadmap

- **Phase 0 *(Done)*:** Foundation, monorepo, tooling, schema, Better Auth base, Hono API, CI, AI workflow docs.
- **Phase 1 (Milestone & Change-Order Wedge — Launchable v1):**
  - *Slice 1 (Done):* Auth, Workspace Settings & Client Directory
  - *Slice 2:* Projects, Deliverable Milestones & Zero-Login Branded Client Portal (`/p/[token]`)
  - *Slice 3:* 30-Second Scope-Creep Change Orders (price/days delta, client approve/decline, audit trail)
  - *Slice 4:* Triggered Milestone & Change-Order Invoicing, Stripe Checkout, Double-Entry Ledger & CSV/PDF Export
- **Phase 2 (Expand Upstream):** Baseline proposals that auto-seed milestones, SOW-to-milestone importer, and durable `pg-boss` reminders.
- **Phase 3 (AWS Deployment):** Swap adapters to S3/SES/SQS, deploy RDS + compute + Secrets Manager via AWS CDK or SST v3.
- **Phase 4 (Optional Expansion):** Activate dormant booking/scheduling tables, AI change-order drafting (`packages/ai`), Xero/QuickBooks sync, and milestone escrow holds.
