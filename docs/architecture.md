# Hex Architecture

## Overview

Hex is a full-stack TypeScript monorepo organized around strict package boundaries so that local development requires zero cloud dependencies while production deployment to AWS requires only adapter swaps and infrastructure-as-code. For per-tool comparisons and trade-offs, see [tech-stack.md](./tech-stack.md). For Biome lint rules, TypeScript strictness, Turborepo, and local infrastructure details, see [tooling.md](./tooling.md).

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
- **CRM & Projects:** `client`, `project` (with unique `portalToken`), `milestone` *(Phase 2 ready)*, `change_order` *(Phase 2 ready)*
- **Scheduling:** `event_type`, `availability_rule`, `booking` (unique active slot protection + optional deposit invoice)
- **Commercials & Financial Core:** `proposal`, `proposal_item`, `invoice`, `invoice_item`, `payment` (idempotent), `ledger_entry` (append-only), `audit_log` (append-only)

## Roadmap

- **Phase 0:** Foundation, monorepo, tooling, schema, Better Auth base, Hono API, CI, AI workflow docs.
- **Phase 1 (Core MVP):** Workspace onboarding, clients, booking & availability, proposals, invoices, PDF download, Stripe checkout, branded client portal.
- **Phase 2 (Differentiation):** Deliverable milestones, client sign-off, scope-creep change orders, automated reminders via durable queue (`pg-boss`).
- **Phase 3 (AWS Deployment):** Swap adapters to S3/SES/SQS, deploy RDS + compute via AWS CDK or SST v3.
- **Phase 4 (Optional Light AI):** Isolated `packages/ai` for drafting proposals or change orders from notes.
