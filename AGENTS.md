# AGENTS.md — Hex Engineering Rules & Invariants

Hex is a **Milestone Sign-Off, Scope-Creep Change-Order & Triggered Billing** platform for agencies and consulting studios (with a zero-login branded client portal `/p/[token]`), built to expand later into broader HoneyBook-style client hub features on an AWS-decoupled full-stack TypeScript monorepo.

Every AI coding session and contributor MUST follow these rules.

## Hard Invariants

1. **Multi-Tenancy (`organizationId` Scoping)**
   - Every business query, mutation, lookup, and background job MUST be explicitly scoped by `organizationId`.
   - Public endpoints (booking pages, client portal `/p/[token]`) must resolve the tenant from an opaque unique token or verified slug before touching any other record.

2. **Financial Math (Integer Minor Units Only)**
   - Store and calculate all monetary values as **integer minor units** (e.g., cents) paired with an ISO currency code (`USD`, `AUD`, `EUR`, `GBP`, `CAD`, `SGD`).
   - Store tax rates as **integer basis points** (e.g., `1000` = 10.00%).
   - Always perform arithmetic via `@hex/core/money`. Never use floating-point arithmetic for currency totals, taxes, or balances.

3. **Immutability & Auditability**
   - Never hard-delete `invoice`, `invoice_item`, `payment`, `ledger_entry`, or `audit_log` rows.
   - Use status transitions (`void`, `refunded`, reversing ledger entries) instead of destructive edits.
   - Record approvals, sign-offs, and financial state changes in `audit_log`.

4. **Ports & Adapters (AWS Decoupling)**
   - Never import or call AWS SDKs, `node:fs`, `nodemailer`, or queue drivers directly from `apps/*` or `packages/core`.
   - Define infrastructure interfaces in `packages/core/src/ports.ts` and implement concrete drivers inside `packages/adapters`.

5. **Pure State Machines**
   - All lifecycle status transitions (`project`, `proposal`, `invoice`, `milestone`, `change_order`) MUST be validated through pure transition functions in `@hex/core/states`.

6. **Spec-First Micro-Task Vertical Slices (Anti-Vibe-Coding Gate)**
   - Before implementing any new feature, write a concise 1-page spec in `docs/specs/NNN-<feature>.md` using `docs/specs/TEMPLATE.md` and wait for approval.
   - Implement every slice **one micro-task at a time** (typically 2–4 files, ≤ ~250–300 lines per turn): never combine DB + API + UI in one turn, and never build more than 1 UI screen or 1 API resource per turn.
   - After every micro-task, run the targeted check for that layer, share clickable file links + exact verify command, and **hard-stop** for Tech Lead review before proceeding.

7. **Verification Gate**
   - Never mark a task complete until `pnpm verify` (`typecheck`, `lint`, `test`, `build`) exits with code `0`.
   - Do not weaken strict TypeScript settings or disable lint rules without an ADR.

## Package Dependency Direction

```text
apps/web, apps/worker  ──►  packages/adapters, packages/db, packages/core
packages/db            ──►  packages/core
packages/adapters      ──►  packages/core
packages/core          ──►  (zod only — zero infra or framework imports)
```

## Key Commands

- `pnpm dev` — Run apps in development mode via Turborepo
- `pnpm verify` — Full CI quality gate (`typecheck && lint && test && build`)
- `pnpm lint:fix` — Auto-format and fix safe Biome issues
- `pnpm db:generate` — Generate Drizzle SQL migrations from schema
- `pnpm db:migrate` — Apply migrations to `DATABASE_URL`
- `pnpm infra:up` / `pnpm infra:down` — Start/stop local Postgres + Mailpit
