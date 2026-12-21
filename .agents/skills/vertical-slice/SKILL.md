---
name: vertical-slice
description: >-
  Use when implementing any new feature or vertical slice in Hex (Phase 1–4)
  to follow the spec-first workflow, maintain architectural invariants, and
  deliver a clear engineering walkthrough.
---

# Vertical Slice Workflow

Follow this end-to-end procedure for every feature slice in Hex so changes stay small, reviewable, and aligned with [AGENTS.md](../../../AGENTS.md).

## Hard Pacing Rules

- Deliver **one micro-task per turn** (typically 2–4 files, ≤ ~250–300 lines).
- **Never** combine DB + API + UI in the same turn.
- **Never** build more than **1 UI screen** or **1 API resource** per turn.
- End **every** micro-task with: clickable links to the changed files, the exact command to test/run that layer, and a **hard stop** waiting for explicit `"next"` / feedback.

## Steps

1. **Task .0 — Spec First (`docs/specs/`)**
   - Create `docs/specs/NNN-<feature>.md` using [TEMPLATE.md](../../../docs/specs/TEMPLATE.md).
   - Define user flow, scope/non-goals, schema delta, API Zod contracts, security/edge cases, and acceptance tests.
   - **Hard stop** for Tech Lead sign-off (and optional independent reviewer pass) before writing any code.

2. **Task .1 — Core Schemas & Pure Logic (`@hex/core`)**
   - Add pure Zod schemas/helpers/domain rules and Vitest unit tests.
   - Run `pnpm --filter @hex/core test` → **hard stop**.

3. **Task .2 — DB Schema & Migration (`@hex/db/schema`)**
   - Follow the `db-migration` skill (`organizationId` + indexes, `*_minor`/`*_bps`, `CHECK` constraints, `onDelete: 'restrict'`).
   - Run `pnpm db:generate` and inspect the generated `.sql` line-by-line → **hard stop**.

4. **Task .3 — DB Repository (`@hex/db/repositories`)**
   - Implement tenant-scoped repository (`organizationId` in every `WHERE`, atomic `db.transaction`, non-PII `audit_log`) + unit tests.
   - Run `pnpm --filter @hex/db test` → **hard stop**.

5. **Task .4 — API Routes (`apps/web/src/server/`)**
   - Mount 1 feature resource in its own route module (with auth/tenant middleware, CSRF guard on mutating routes, `.strict()` Zod validation) + in-memory `apiApp.request()` tests.
   - Run `pnpm --filter @hex/web test` → **hard stop**.

6. **Task .5+ — 1 UI Screen per Turn (`apps/web/src/app/`)**
   - Build a single minimal, clean Next.js App Router page + its focused component.
   - Share the local URL so the Tech Lead can click through it live → **hard stop**.

7. **Final Task — Audits, Verify Gate & Walkthrough**
   - Apply `security-audit` for auth, RBAC, public routes (`/p/[token]`, booking links), file uploads, or webhooks.
   - Apply `finops-review` for money math, taxes, proposals, invoices, payments, ledger entries, audit logs, booking locks, milestones, or change orders.
   - Run `pnpm verify` (`typecheck && lint && test && build`) and confirm exit code `0`.
   - Close with a concise walkthrough linking the changed files and noting any trade-offs or follow-ups.
