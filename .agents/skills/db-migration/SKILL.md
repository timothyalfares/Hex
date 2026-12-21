---
name: db-migration
description: >-
  Use when adding or modifying PostgreSQL tables, columns, foreign keys, or
  indexes in packages/db to enforce Hex schema invariants and safely generate
  Drizzle SQL migrations.
---

# Database Migration Workflow

Use this runbook for every change inside `packages/db/src/schema/`.

## Steps

1. **Check Schema Invariants Before Editing**
   - Every business table includes `organizationId` (FK to `organization.id`) with an index.
   - Monetary values use integer minor units (`*_minor`) paired with ISO `currency`; tax rates use integer basis points (`*_bps`).
   - Financial and audit tables (`invoice`, `invoice_item`, `payment`, `ledger_entry`, `audit_log`) use `onDelete: 'restrict'` — never cascade-delete financial history.
   - Idempotent records (`payment`) enforce a `UNIQUE` `idempotency_key`; active slot reservations use partial unique indexes (`WHERE status <> 'cancelled'`).
   - Export any new schema file from `packages/db/src/schema/index.ts`.

2. **Generate Migration (Offline)**
   - Run `pnpm db:generate`.
   - Open the newly created `.sql` file in `packages/db/drizzle/` and inspect it line-by-line:
     - Confirm no accidental `DROP TABLE` / `DROP COLUMN` or destructive type narrowing.
     - Confirm expected `UNIQUE` constraints, foreign keys, and tenant indexes are present.
     - Check whether backfills or multi-step migrations are needed for existing data.

3. **Typecheck & Lint**
   - Run `pnpm --filter @hex/db typecheck && pnpm lint` and confirm exit code `0`.

4. **Apply Migration Reminder**
   - Note that the user should run `pnpm db:migrate` against their running PostgreSQL instance (local Docker or target RDS) and commit both the TS schema and generated SQL/snapshot together.
