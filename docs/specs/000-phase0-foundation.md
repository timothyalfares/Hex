# Spec 000: Phase 0 — Monorepo Foundation & AI-First Guardrails

- **Status:** Implemented
- **Phase:** Phase 0
- **Date:** 2026-12-20

## 1. Goal

Bootstrap the Hex monorepo with clean package boundaries, strict tooling, AI engineering rules, complete initial Drizzle schema (HoneyBook MVP + Phase 2 Milestones & Change Orders), Better Auth base config, Hono API starter, and offline-verifiable CI checks.

## 2. Scope

- **In scope:**
  - `pnpm` + Turborepo workspace with `apps/web`, `apps/worker`, `packages/core`, `packages/db`, `packages/adapters`
  - Strict TypeScript, Biome, Vitest, GitHub Actions CI, `docker-compose.yml`, `.env.example`
  - `AGENTS.md`, `docs/architecture.md`, ADRs, spec template
  - `@hex/core`: minor-unit money math, lifecycle state machines, infra ports
  - `@hex/db`: Better Auth + CRM/Milestone/Change Order + Scheduling + Billing/Ledger/Audit Drizzle schema + initial migration
  - `@hex/adapters`: local storage (path-traversal safe), SMTP & console email, in-memory queue
  - `@hex/web`: Next.js 15 foundation page, lazy Better Auth handler, Hono `/api/health` and `/api/v1/meta`
  - `@hex/worker`: skeleton worker wiring queue + email adapter
- **Out of scope:**
  - Live database seed or UI CRUD flows (Phase 1 Slice 1)
  - Stripe Checkout integration and PDF generation (Phase 1)
  - AWS CDK/SST infrastructure (Phase 3)

## 3. Acceptance Criteria

- [x] `packages/db/drizzle/` contains generated initial SQL migration
- [x] `pnpm verify` passes completely offline without a live Postgres instance
