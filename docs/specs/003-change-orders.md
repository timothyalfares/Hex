# Spec 003: 30-Second Scope-Creep Change Orders

- **Status:** Implemented
- **Phase:** Phase 1 (Slice 3)
- **Date:** 2026-12-23

## 1. Goal & User Flow

Deliver the core Hex paid wedge defined in [ADR-0003](../adr/0003-milestone-change-order-wedge.md) and `PF-001`: agencies turn mid-project scope requests (e.g., from Slack or email) into a shareable, audit-logged approval inside the **existing** zero-login client portal (`/p/[token]`) in under 30 seconds — using 4 fields (`title`, `description?`, `amountDeltaMinor`, `daysDelta`).

### Happy Path

1. Agency user opens `/dashboard/projects/[id]` and clicks **New change order**.
2. Enters `title`, optional `description`, `amountDeltaMinor` (positive add-on, `$0` schedule-only change, or `owner`/`admin`-only negative scope credit — inheriting `project.currency`), and `daysDelta` (integer days; positive, zero, or negative). Must change price or timeline (`amountDeltaMinor !== 0 || daysDelta !== 0`).
3. Saves as `draft` (or clicks **Send to client** right after). Agency can edit or recall `sent → draft` (`action: 'change_order.recalled'`, `actorType: 'user'`) before the client responds.
4. Agency shares the project's existing `/p/[token]` portal link (no new login or DocuSign link).
5. Client opens `/p/[token]` and sees the **Change orders** section plus the combined **Adjusted scope total** (`Milestones + Approved change orders`).
   - Only `sent` change orders appear on the public portal (alongside terminal `approved` / `declined` records); **`draft` change orders remain hidden**.
6. On any `sent` change order (while `project.status === 'active'`), the client either:
   - Enters full name + clicks **Approve** → atomic `sent → approved`, stamps `approvedAt` + `approvedBy`, appends `change_order.approved` (`actorType: 'client'`, `actorId: project.clientId`, non-PII `{ amountDeltaMinor, currency, daysDelta }`) to `audit_log`.
   - Enters full name + optional decline note + clicks **Decline** → atomic `sent → declined`, stamps `declinedAt` + `declinedBy` + optional `declineNote`, appends `change_order.declined` (`actorType: 'client'`, `actorId: project.clientId`) to `audit_log`.
7. Both `/dashboard/projects/[id]` and `/p/[token]` immediately reflect the updated **Approved change orders** delta and **Adjusted scope total** (feeding directly into Slice 4 triggered invoicing).

## 2. Scope

- **In scope:**
  - `change_order` schema hardening + `0003_*.sql` migration
  - Pure state-machine update (`CHANGE_ORDER_TRANSITIONS.sent` allows recall to `'draft'`)
  - `@hex/core/change-orders` schemas, `computeChangeOrderSummary`, and `computeAdjustedScopeTotal`
  - Change orders CRUD (edit/delete `draft` only; `owner`/`admin` delete; send `draft → sent`; recall `sent → draft`)
  - Agency UI section inside `/dashboard/projects/[id]` + adjusted scope summary
  - Public portal section inside `/p/[token]` (`approve` / `decline` with optional note; hides `draft` rows)
- **Out of scope:**
  - Triggered invoicing, Stripe Checkout, double-entry ledger entries, CSV/PDF exports (Slice 4)
  - Transactional email notifications via Resend (Slice 5)
  - Linking a change order to a specific milestone row or auto-creating milestone rows on approval
  - AI change-order drafting from Slack threads (`PF-008`, Phase 4)

## 3. Data Model Changes (`0003_*.sql`)

Changes to the existing `change_order` table in [crm.ts](../../packages/db/src/schema/crm.ts#L141-L169) (empty table — safe `ALTER TABLE`, zero data loss):

1. **New columns:**
   - `declinedAt: timestamp('declined_at')`
   - `declinedBy: text('declined_by')`
   - `declineNote: text('decline_note')`
   - `sentAt: timestamp('sent_at')`
2. **Indexes:**
   - Add `index('change_order_project_status_idx').on(table.projectId, table.status)`
3. **SQL `CHECK` constraints:**
   - `change_order_title_non_empty_chk`: `length(btrim(title)) > 0`
   - `change_order_status_chk`: `status IN ('draft', 'sent', 'approved', 'declined')`
   - `change_order_currency_chk`: `currency IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`
   - `change_order_days_delta_chk`: `days_delta BETWEEN -3650 AND 3650`
   - `change_order_approved_pair_chk`: `((status = 'approved') = (approved_at IS NOT NULL AND approved_by IS NOT NULL)) AND (approved_by IS NULL OR length(btrim(approved_by)) >= 2)`
   - `change_order_declined_pair_chk`: `((status = 'declined') = (declined_at IS NOT NULL AND declined_by IS NOT NULL)) AND (declined_by IS NULL OR length(btrim(declined_by)) >= 2)`
   - `change_order_decline_note_chk`: `(decline_note IS NULL) OR (status = 'declined' AND length(btrim(decline_note)) > 0)`

### Project-Status × Mutation Matrix (Enforced Inside `db.transaction`)

| Project Status | Agency Create / Edit / Send / Recall / Delete | Public Portal `GET` | Public Portal `POST` (`approve` / `decline`) |
| :--- | :--- | :--- | :--- |
| `inquiry` / `proposal` | Allowed (active setup) | Read-only (non-draft rows) | `409 INVALID_STATE_TRANSITION` |
| `active` | Allowed (subject to `draft`/`sent` lock rules) | Non-draft rows | Allowed on `sent` |
| `completed` | Blocked (`409 PROJECT_COMPLETED`) | Read-only (non-draft rows) | `409 PROJECT_COMPLETED` |
| `archived` | Blocked (`409 PROJECT_ARCHIVED`) | `404 NOT_FOUND` | `404 NOT_FOUND` |

## 4. API & Contracts

New `ApiErrorCode` values in `@hex/core/schemas`: `CHANGE_ORDER_LOCKED` (`409`), `CREDIT_EXCEEDS_SCOPE` (`409`).

### Shared Domain Rules (`@hex/core/change-orders`)

- `amountDeltaMinor`: signed integer, `-INT4_MAX..INT4_MAX` (supports add-ons, `$0` schedule extensions, and `owner`/`admin`-only scope credits; inherits `project.currency`).
- `daysDelta`: signed integer, `-3650..3650` (default `0`).
- **No-op guard:** Create schema (and resulting merged state on `PATCH`) must satisfy `amountDeltaMinor !== 0 || daysDelta !== 0`; empty `$0 / 0 days` change orders are rejected with `400 VALIDATION_ERROR`.
- `declineNote`: optional nullable trimmed string `1..1000` (empty string normalizes to `null`).
- `PATCH` schema: `.strict()`, non-empty refine (rejects immutable `currency`/`projectId`/`organizationId` and `{}` with `400`).
- `CHANGE_ORDER_TRANSITIONS`: update `sent` to `['approved', 'declined', 'draft']` (agency-only recall; `approved` and `declined` remain strictly terminal).
- `changeOrderSummary`: `{ currency, approvedDeltaMinor, pendingDeltaMinor, approvedDaysDelta, totalCount, sentCount, approvedCount, declinedCount }` computed via `@hex/core/money`.
- **Adjusted scope total:** `addMoney(money(milestoneSummary.totalMinor, currency), money(changeOrderSummary.approvedDeltaMinor, currency))` — guaranteed `>= 0` by the `$0` net-scope floor below.
- Ordering: `createdAt DESC, id ASC` (newest change orders at top for quick scanning).

### Authenticated Agency Routes (`/api/v1/*`, `requireTenantSession` + `csrf()`)

`GET /api/v1/projects/:id` extends its response with `changeOrders` and `changeOrderSummary` (existing fields preserved — backwards compatible).

| Method & Path | Role | Schema / Rules | Response |
| :--- | :--- | :--- | :--- |
| `POST /api/v1/projects/:id/change-orders` | Any (`owner`/`admin` if `amountDeltaMinor < 0`) | `.strict()`: `title`, `description?`, `amountDeltaMinor`, `daysDelta` (default `0`); non-no-op; `$0` floor check on credits; starts `draft` | `201 { changeOrder }` / `403` / `404` / `409` |
| `PATCH /api/v1/projects/:id/change-orders/:changeOrderId` | Any (`owner`/`admin` if current or target `amountDeltaMinor < 0`) | `.strict()` non-empty; **only while `status === 'draft'`**; merged non-no-op & `$0` floor check | `200 { changeOrder }` / `403` / `404` / `409` |
| `POST /api/v1/projects/:id/change-orders/:changeOrderId/status` | Any (`owner`/`admin` if `amountDeltaMinor < 0`) | `.strict()`: `{ status: 'draft' \| 'sent' }` (`draft → sent` send with `$0` floor check, `sent → draft` recall; **cannot** set `approved`/`declined`) | `200 { changeOrder }` / `403` / `404` / `409` |
| `DELETE /api/v1/projects/:id/change-orders/:changeOrderId` | `owner` \| `admin` | Allowed **only while `status === 'draft'`** | `204` / `403` / `404` / `409 CHANGE_ORDER_LOCKED` |

### Public Client Portal Routes (`/api/public/portal/*`, zero session cookie)

Explicit DTO allowlist (`PublicPortalChangeOrderDTO` excludes `organizationId`, `projectId`, `createdAt`, `updatedAt`, and **filters out `draft` rows**): `{ id, title, description, amountDeltaMinor, currency, daysDelta, status, sentAt, approvedAt, approvedBy, declinedAt, declinedBy, declineNote }`.

`GET /api/public/portal/:token` extends its response with `changeOrders` (non-draft only) and `changeOrderSummary` (`draft` count excluded on public responses).

| Method & Path | Guards & Body | Response |
| :--- | :--- | :--- |
| `POST /api/public/portal/:token/change-orders/:changeOrderId/approve` | Same Spec 002 §5 strict guard order (Origin → JSON → 16 KB → `:token` `404` → UUID `400` → Zod `400`): `{ signerName }` | `200 { changeOrder }` / `400` / `403` / `404` / `409` |
| `POST /api/public/portal/:token/change-orders/:changeOrderId/decline` | Same strict guard order: `{ signerName, note? }` (`note` optional, max `1000`) | `200 { changeOrder }` / `400` / `403` / `404` / `409` |

## 5. Edge Cases & Security

- **Draft confidentiality:** Public portal `GET` and `POST` must **never** reveal `draft` change orders. Calling `approve` or `decline` on a `draft` (or cross-project) `changeOrderId` returns `404 NOT_FOUND` (no existence oracle).
- **Credit RBAC (`amountDeltaMinor < 0`):** Creating, editing (when current or target `amountDeltaMinor < 0`), sending, or recalling a negative scope credit requires `owner` | `admin` (`403 FORBIDDEN_ROLE`). Regular `member` users may still handle positive add-ons (`> 0`) and `$0` schedule-only change orders.
- **\$0 net-scope floor & concurrent credit approval safety:** Whenever creating, editing, sending, or client-approving a credit (`amountDeltaMinor < 0`), enforce inside `db.transaction` that `milestoneTotalMinor + approvedChangeOrderDeltaMinor + creditAmountDeltaMinor >= 0` (`409 CREDIT_EXCEEDS_SCOPE`). On client approval of a credit, lock the `project` row **`FOR UPDATE`** (instead of `FOR SHARE`) so two concurrent `sent` credits cannot both pass the floor check and drive net scope below `$0`. Reducing a milestone's `amountMinor` or deleting a `pending` milestone must also preserve `milestoneTotalMinor + approvedChangeOrderDeltaMinor >= 0` (`409 CREDIT_EXCEEDS_SCOPE`). *(In Slice 4, approved credits apply as negative discount line items on the next invoice, floored at `$0`; Stripe Checkout never charges negative totals.)*
- **Concurrent approval vs. recall/archive:** Inside `db.transaction`, lock project (`FOR UPDATE` on credit approval, else `FOR SHARE`; require `status === 'active'`), lock change order `FOR UPDATE` (verify `projectId` + `organizationId`), validate via `transitionChangeOrder`, and run conditional `UPDATE ... WHERE status = 'sent' RETURNING *` (`409 INVALID_STATE_TRANSITION` if lost race). Recall clears `sentAt` to `null`.
- **Non-PII `audit_log`:** Client actions set `actorType: 'client'`, `actorId: project.clientId`. Never log `approvedBy`, `declinedBy`, `declineNote`, or `portalToken` in `audit_log` or error logs. Record `{ amountDeltaMinor, currency, daysDelta }` on `change_order.approved` and `{ amountDeltaMinor, currency, daysDelta, hasNote }` on `change_order.declined`.
- **Signed integer math & UI fat-finger prevention:** Format negative deltas clearly (`-$500.00`, `-2 days`), zero as `$0.00` / `No schedule change`, positive as `+$2,500.00` / `+5 days`. UI uses an explicit **Add-on (`+`) / Scope credit (`-`)** toggle (credit option enabled only for `owner`/`admin`), a live signed preview, integer string-splitting (zero float multiplication), and a visible **Scope credit** badge on negative change orders across both `/dashboard/projects/[id]` and `/p/[token]`.
- **Re-use existing guards:** All 6 `PORTAL_SECURITY_HEADERS`, `readBoundedBodyText(c, 16 * 1024)`, and `Cache-Control: no-store` apply identically to Change Order routes.

## 6. Micro-Task Execution Plan (Strictly ≤ 2–4 Files / 1 Layer per Turn)

| Task | Scope | Files | Verify Command |
| :--- | :--- | :--- | :--- |
| **3.1** | Core state transition + schemas + summary helpers + unit tests | `packages/core/src/states.ts`, `schemas.ts` (`CHANGE_ORDER_LOCKED`, `CREDIT_EXCEEDS_SCOPE`), `change-orders.ts`, `package.json`, `index.ts`, `__tests__/change-orders.test.ts` | `pnpm --filter @hex/core test` |
| **3.2** | DB schema hardening + `0003_*.sql` migration | `packages/db/src/schema/crm.ts`, `drizzle/0003_*.sql` | `pnpm db:generate && pnpm --filter @hex/db typecheck` |
| **3.3a** | Agency change-order repo + extend `project-repository.ts` & milestone `$0` floor check | `packages/db/src/repositories/change-order-repository.ts`, `milestone-repository.ts`, `project-repository.ts`, `project-types.ts`, `index.ts` | `pnpm --filter @hex/db test && pnpm --filter @hex/db typecheck` |
| **3.3b** | Extend `portal-repository.ts` (hide drafts, `approve`, `decline`) | `packages/db/src/repositories/portal-repository.ts`, `project-types.ts`, `index.ts` | `pnpm --filter @hex/db test && pnpm --filter @hex/db typecheck` |
| **3.4a** | Hono agency change-order API + thin `vi.fn()` unit tests | `apps/web/src/server/routes/change-orders.ts`, `app.ts`, `__tests__/change-orders-api.test.ts` | `pnpm --filter @hex/web test` |
| **3.4b** | Hono public portal change-order routes + tests | `apps/web/src/server/routes/public-portal.ts`, `__tests__/portal-api.test.ts` | `pnpm --filter @hex/web test` |
| **3.5** | UI: Change orders section + adjusted scope total on `/dashboard/projects/[id]` | `apps/web/src/app/dashboard/projects/[id]/page.tsx`, `components/project-change-orders.tsx`, `components/project-detail.tsx` | `pnpm --filter @hex/web typecheck && pnpm --filter @hex/web build` |
| **3.6** | UI: Change orders section (`approve`/`decline`) + adjusted scope on `/p/[token]` | `apps/web/src/app/p/[token]/page.tsx`, `components/public-portal-view.tsx` | `pnpm --filter @hex/web typecheck && pnpm --filter @hex/web build` |
| **3.7** | Final Gate: `security-audit`, `finops-review`, `pnpm verify`, live E2E | Spec status → `Implemented` | `pnpm verify` |

## 7. Acceptance Criteria & Tests

- [x] `@hex/core` unit tests for `sent → draft` recall, terminal `approved`/`declined`, signed `amountDeltaMinor` & `daysDelta` bounds, no-op `$0 / 0 days` rejection, optional `declineNote`, `computeChangeOrderSummary`, and `computeAdjustedScopeTotal`
- [x] `0003_*.sql` inspected line-by-line (all new columns, index, and `CHECK` constraints present; zero dropped data)
- [x] `@hex/web` Hono tests covering: `draft`-only edit/delete (`409 CHANGE_ORDER_LOCKED`), `owner`/`admin` delete & negative-credit RBAC (`403 FORBIDDEN_ROLE`), `$0` net-scope floor (`409 CREDIT_EXCEEDS_SCOPE`), no-op `$0 / 0 days` (`400`), agency blocked from `approved`/`declined`, recall `sent → draft`, public portal `draft` invisibility (`404` on direct `approve`/`decline`), cross-project `changeOrderId` `404`, strict Origin/Content-Type/16 KB guards, concurrent approval/credit race (`409`, `FOR UPDATE`), non-PII `audit_log`, and all 6 security headers
- [x] `security-audit` & `finops-review` checklists completed on final diff
- [x] `pnpm verify` exits `0` + live E2E browser smoke check across agency dashboard and `/p/[token]`

## 8. Confirmed Decisions

1. **Signed deltas & credit controls:** `amountDeltaMinor` accepts positive add-ons, `$0` schedule extensions, and negative scope credits; enforces non-no-op (`amountDeltaMinor !== 0 || daysDelta !== 0`), a `$0` net-scope floor (`409 CREDIT_EXCEEDS_SCOPE`, locked `FOR UPDATE` on credit approval and guarded on milestone edits/deletes), and an explicit **Add-on (`+`) / Scope credit (`-`)** UI toggle + **Scope credit** badge.
2. **Recall & decline note:** Agency can recall `sent → draft` before client action; client decline accepts an optional note (`1..1000`).
3. **Rollup model:** Dedicated Change Orders section on both `/dashboard/projects/[id]` and `/p/[token]`, combined into an **Adjusted Scope Total** (`Milestones + Approved Change Orders`).
4. **Permissions:** Any workspace member creates, edits, sends, and recalls `+` add-ons and `$0` schedule extensions; `owner`/`admin` only can create, edit, send, or recall negative credits (`amountDeltaMinor < 0`) and delete `draft` change orders.
