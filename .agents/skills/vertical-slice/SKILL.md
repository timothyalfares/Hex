---
name: vertical-slice
description: >-
  Use when implementing any new feature or vertical slice in Hex (Phase 1–4)
  to follow the spec-first workflow, maintain architectural invariants, and
  deliver a clear engineering walkthrough.
---

# Vertical Slice Workflow

Follow this end-to-end procedure for every feature slice in Hex so changes stay small, reviewable, and aligned with [AGENTS.md](../../../AGENTS.md).

## Steps

1. **Spec First (`docs/specs/`)**
   - Create `docs/specs/NNN-<feature>.md` using [TEMPLATE.md](../../../docs/specs/TEMPLATE.md).
   - Define user flow, scope/non-goals, schema delta, API Zod contracts, security/edge cases, and acceptance tests.
   - Pause and get Tech Lead sign-off on the spec before writing implementation code.

2. **Implement Thinly Across Layers**
   - **Database:** Update `packages/db/src/schema/` and follow the `db-migration` skill.
   - **Domain Core:** Put pure business logic, minor-unit math, and state transitions in `packages/core` with Vitest unit tests.
   - **API:** Add Hono routes in `apps/web/src/server/` with auth/tenant middleware, Zod validation, and in-memory route tests (`apiApp.request()`).
   - **UI:** Build minimal, clean Next.js App Router pages/components wired to the API.

3. **Targeted Audits**
   - Apply the `security-audit` skill whenever touching auth, RBAC, public routes (`/p/[token]`, booking links), file uploads, or webhooks.
   - Apply the `finops-review` skill whenever touching money math, taxes, proposals, invoices, payments, ledger entries, audit logs, booking locks, milestones, or change orders.

4. **Verify Gate**
   - Run `pnpm verify` (`typecheck && lint && test && build`) and confirm exit code `0`.

5. **Tech Lead Walkthrough**
   - Close with a concise summary of what changed, *why* each design choice was made, any trade-offs/edge cases, and clickable file links so nothing feels opaque.
