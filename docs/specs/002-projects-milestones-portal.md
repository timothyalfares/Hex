# Spec 002: Projects, Deliverable Milestones & Zero-Login Client Portal (`/p/[token]`)

- **Status:** Implemented
- **Phase:** Phase 1 (Slice 2)
- **Date:** 2026-12-22

## 1. Goal & User Flow

Deliver the core Hex wedge defined in [ADR-0003](../adr/0003-milestone-change-order-wedge.md) and `PF-002`: agencies create active projects with priced deliverable milestones, advance them to client review, and collect **audit-logged client sign-offs or change requests** through a zero-login branded portal (`/p/[token]`).

### Happy Path

1. Agency user opens `/dashboard/projects`, creates a **Project** linked to an existing `client`.
   - New projects start in `status: 'active'` (the DB column default `'inquiry'` stays intact for Phase 2 proposals).
   - `currency` defaults from `workspace_settings.defaultCurrency` (falling back to `WORKSPACE_SETTINGS_DEFAULTS.defaultCurrency`), can be overridden on create, and is **locked afterward**.
   - Server generates a 256-bit `crypto.randomBytes(32).toString('base64url')` `portalToken` (43 chars).
2. On `/dashboard/projects/[id]`, agency adds ordered **Deliverable Milestones** (`title`, `description?`, `dueDate?` as `YYYY-MM-DD`, integer `amountMinor` inheriting `project.currency`). When `sortOrder` is omitted, it auto-increments via `COALESCE(MAX(sort_order) + 1, 0)` inside the transaction.
3. Agency advances a milestone `pending → in_progress → ready_for_review` (validated via `@hex/core/states`). If a typo or pricing error is spotted, the agency **can recall** `ready_for_review → in_progress` (`action: 'milestone.recalled'`, `actorType: 'user'`).
4. Client opens `/p/[token]` with **no login**, sees contrast-safe `brandColor` branding, project overview, milestone totals (via `@hex/core/money`), and milestone cards.
5. On any `ready_for_review` milestone (while `project.status === 'active'`), the client either:
   - Enters full name + clicks **Approve & Sign Off** → atomic `ready_for_review → signed_off`, stamps `signedOffAt` + `signedOffBy`, **clears** `revisionNote`/`revisionRequestedAt` to `null`, appends `milestone.signed_off` (`actorType: 'client'`, `actorId: project.clientId`, non-PII `{ amountMinor, currency, sortOrder }`) to `audit_log`.
   - Enters full name + revision note + clicks **Request Changes** → atomic `ready_for_review → in_progress`, stores `revisionNote` + `revisionRequestedAt`, appends `milestone.changes_requested` (`actorType: 'client'`, `actorId: project.clientId`) to `audit_log`.
6. Agency `owner` or `admin` can click **Rotate Portal Link** to immediately invalidate a leaked URL (`action: 'project.portal_token_rotated'`, never logging old/new tokens).

## 2. Scope

- **In scope:**
  - Projects CRUD (archive-only via state machine — no hard-delete)
  - Milestones CRUD (terms + `sortOrder` frozen in `ready_for_review`/`signed_off`; delete only while `pending` by `owner`/`admin`)
  - Agency milestone recall (`ready_for_review → in_progress`)
  - Portal token rotation (`owner`/`admin` only)
  - Public branded portal `/p/[token]` with strict origin/header guards, sign-off, and request-changes actions
  - Refactoring `apps/web/src/server/app.ts` into modular route files (`routes/helpers.ts`, `workspace.ts`, `clients.ts`, `projects.ts`, `milestones.ts`, `public-portal.ts`)
  - 3 focused UI screens (1 per micro-task): `/dashboard/projects`, `/dashboard/projects/[id]`, `/p/[token]`
- **Out of scope:**
  - Scope-creep Change Orders (Slice 3)
  - Triggered milestone invoicing, Stripe Checkout, double-entry ledger entries, CSV/PDF exports (Slice 4)
  - Email notifications on review/sign-off (Slice 4 / Phase 2)
  - File attachments, client login accounts, and tightening missing-`Origin` on `/api/v1/*` *(logged as follow-up after Task 2.4a)*

## 3. Data Model Changes (`0002_*.sql`)

Changes to [crm.ts](../../packages/db/src/schema/crm.ts) (all tables empty — safe FK constraint swap, zero data loss):

1. **Change `onDelete: 'cascade'` → `'restrict'`** on:
   - `project.organizationId`
   - `milestone.organizationId`, `milestone.projectId`
   - `changeOrder.organizationId`, `changeOrder.projectId` *(protects `signed_off` milestones and immutable audit trails across Slices 2–4)*
2. **`project` table:**
   - Add `.$onUpdate(() => new Date())` on `updatedAt`.
   - Add `index('project_org_status_idx').on(table.organizationId, table.status)`.
   - Add SQL `CHECK` constraints:
     - `project_title_non_empty_chk`: `length(btrim(title)) > 0`
     - `project_portal_token_chk`: `portal_token ~ '^[A-Za-z0-9_-]{43,}$'`
     - `project_status_chk`: `status IN ('inquiry', 'proposal', 'active', 'completed', 'archived')`
     - `project_currency_chk`: `currency IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`
3. **`milestone` table:**
   - Add `sortOrder: integer('sort_order').notNull().default(0)`.
   - Add `revisionNote: text('revision_note')` and `revisionRequestedAt: timestamp('revision_requested_at')`.
   - Add `.$onUpdate(() => new Date())` on `updatedAt`.
   - Add `index('milestone_project_sort_idx').on(table.projectId, table.sortOrder)`.
   - Add SQL `CHECK` constraints:
     - `milestone_title_non_empty_chk`: `length(btrim(title)) > 0`
     - `milestone_amount_non_negative_chk`: `amount_minor >= 0`
     - `milestone_sort_order_non_negative_chk`: `sort_order >= 0`
     - `milestone_status_chk`: `status IN ('pending', 'in_progress', 'ready_for_review', 'signed_off')`
     - `milestone_currency_chk`: `currency IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`
     - `milestone_signoff_pair_chk`: `(status = 'signed_off') = (signed_off_at IS NOT NULL AND signed_off_by IS NOT NULL)` AND `(signed_off_by IS NULL OR length(btrim(signed_off_by)) >= 2)`
     - `milestone_revision_pair_chk`: `(revision_note IS NULL) = (revision_requested_at IS NULL)` AND `(revision_note IS NULL OR length(btrim(revision_note)) > 0)`

### Project-Status × Mutation Matrix (Enforced Inside `db.transaction`)

| Project Status | Agency Edit / Milestone Create, Edit, Transition, Delete | Rotate Portal Token | Public Portal `GET` | Public Portal `POST` |
| :--- | :--- | :--- | :--- | :--- |
| `inquiry` / `proposal` | Allowed (active setup) | `owner`/`admin` | Read-only | `409 INVALID_STATE_TRANSITION` |
| `active` | Allowed (subject to milestone lock rules) | `owner`/`admin` | Full view | Allowed on `ready_for_review` |
| `completed` | Blocked (`409 PROJECT_COMPLETED`) | `owner`/`admin` | Read-only | `409 PROJECT_COMPLETED` |
| `archived` | Blocked (`409 PROJECT_ARCHIVED`) | Blocked (`409 PROJECT_ARCHIVED`) | `404 NOT_FOUND` | `404 NOT_FOUND` |

Transitioning a project to `completed` or `archived` requires `owner` | `admin`. Unsigned milestones do not deadlock `active → completed` (frozen read-only afterward).

## 4. API & Contracts

New `ApiErrorCode` values in `@hex/core/schemas`: `INVALID_STATE_TRANSITION` (`409`), `MILESTONE_LOCKED` (`409`), `PROJECT_ARCHIVED` (`409`), `PROJECT_COMPLETED` (`409`).

### Shared Field Rules

- `amountMinor` and `sortOrder`: integer, `0..2_147_483_647` (PostgreSQL `int4` max, preventing `22003` overflow).
- `dueDate`: strict calendar date `YYYY-MM-DD` (validated round-trip, stored at UTC midnight); `null` or `""` clears to `null`.
- `PATCH` schemas: `.strict()` (rejects immutable `currency`/`clientId` and `organizationId` with `400`) and `.refine(Object.keys(d).length > 0)` (rejects `{}` with `400`).
- `signerName`: single-line trimmed string `2..120` (rejects control chars/newlines).
- `milestones` ordered deterministically by `sortOrder ASC, createdAt ASC, id ASC`.
- `summary`: `{ currency, totalMinor, signedOffMinor, totalCount, signedOffCount }` computed via `@hex/core/money`.

### Authenticated Agency Routes (`/api/v1/*`, `requireTenantSession` + `csrf()`)

| Method & Path | Role | Schema / Rules | Response |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/projects` | Any member | `status?`, `clientId?`, `q?` (max `100`, `ESCAPE '\\'` on `title`), `limit` (`1..100`, default `50`), `offset` (`0..100000`) | `200 { projects, total }` (`createdAt DESC, id ASC`) |
| `POST /api/v1/projects` | Any member | `.strict()`: `clientId`, `title`, `description?`, `currency?`; checks `client` inside tx (`FOR SHARE`), starts `status: 'active'` | `201 { project }` / `404` missing/cross-tenant client |
| `GET /api/v1/projects/:id` | Any member | `:id` UUID | `200 { project, client, milestones, summary }` / `404` |
| `PATCH /api/v1/projects/:id` | Any member | `.strict()` non-empty: `title?`, `description?` | `200 { project }` / `409 PROJECT_ARCHIVED` |
| `POST /api/v1/projects/:id/status` | Any (`owner`/`admin` for `completed`/`archived`) | `.strict()`: `{ status }` via `transitionProject` | `200 { project }` / `403` / `409` |
| `POST /api/v1/projects/:id/rotate-portal-token` | `owner` \| `admin` | Rejects malformed/unexpected body (`400`) | `200 { portalToken }` / `403` / `409 PROJECT_ARCHIVED` |
| `POST /api/v1/projects/:id/milestones` | Any member | `.strict()`: `title`, `description?`, `dueDate?`, `amountMinor`, `sortOrder?` (inherits `project.currency`) | `201 { milestone }` / `409` |
| `PATCH /api/v1/projects/:id/milestones/:milestoneId` | Any member | `.strict()` non-empty; locks terms + `sortOrder` when `ready_for_review`/`signed_off` | `200 { milestone }` / `409 MILESTONE_LOCKED` |
| `POST /api/v1/projects/:id/milestones/:milestoneId/status` | Any member | `.strict()`: `{ status }` (`pending → in_progress \| ready_for_review`, `in_progress → ready_for_review`, `ready_for_review → in_progress` recall; **cannot** set `signed_off`) | `200 { milestone }` / `409` |
| `DELETE /api/v1/projects/:id/milestones/:milestoneId` | `owner` \| `admin` | Allowed only while `status === 'pending'` | `204` / `403` / `404` / `409 MILESTONE_LOCKED` |

### Public Client Portal Routes (`/api/public/portal/*`, zero session cookie)

Explicit DTO allowlist (`PublicPortalMilestoneDTO` excludes `organizationId` and `projectId`): `{ id, title, description, dueDate, amountMinor, currency, sortOrder, status, signedOffAt, signedOffBy, revisionNote, revisionRequestedAt }`. Shared loader `getPublicPortalByToken(token)` (wrapped in React `cache()` for `/p/[token]/page.tsx`) avoids duplicate logic and internal HTTP `fetch`.

| Method & Path | Checks / Body | Response |
| :--- | :--- | :--- |
| `GET /api/public/portal/:token` | Validate `:token` matches `^[A-Za-z0-9_-]{43}$` | `200 { workspace: { name, brandColor }, project: { title, description, status, currency }, client: { name, company }, milestones, summary }` / `404` |
| `POST /api/public/portal/:token/milestones/:milestoneId/sign-off` | Strict guard → `:token` → `:milestoneId` UUID → `{ signerName }` | `200 { milestone }` / `400` / `403` / `404` / `409` |
| `POST /api/public/portal/:token/milestones/:milestoneId/request-changes` | Strict guard → `:token` → `:milestoneId` UUID → `{ signerName, note }` (`5..1000`) | `200 { milestone }` / `400` / `403` / `404` / `409` |

## 5. Edge Cases & Security

- **Strict Origin/CSRF guard on `/api/public/portal/*` POSTs:** Do **not** rely on Hono `csrf()` alone (it skips `application/json`). Require `Content-Type` starting with `application/json`, reject `Sec-Fetch-Site: cross-site`, **require** `Origin` header present and strictly in `trustedOrigins` (reject missing `Origin` and `Origin: null` with `403 CSRF_FORBIDDEN`), and cap body size at **16 KB**.
- **HTTP security headers (`apps/web/next.config.ts` `headers()` + Hono responses):** On `/p/:path*` and `/api/public/portal/:path*`, emit `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow, noarchive`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Content-Security-Policy: frame-ancestors 'none'`. Set `metadata.robots = { index: false, follow: false, nocache: true }` and `export const dynamic = 'force-dynamic'` on `/p/[token]/page.tsx`.
- **Execution order & race safety on portal POSTs:** (1) Origin/`Content-Type`/size (`403`/`400`), (2) token format & lookup (`404` for invalid/rotated/`archived`), (3) `:milestoneId` UUID (`400`), (4) body Zod (`400`), (5) inside `db.transaction`: lock project `WHERE portal_token = $1 FOR SHARE` (require `status === 'active'`, else `409` or `404` if rotated/archived), verify milestone exists for `(milestoneId, project.id, project.organizationId)` (**`404`** if missing/other project), conditional `UPDATE ... WHERE status = 'ready_for_review' RETURNING *` (**`409`** if wrong state / lost race).
- **Non-PII `audit_log`:** Client portal actions set `actorType: 'client'`, `actorId: project.clientId`. Never log `signerName`, `revisionNote`, or `portalToken` in `audit_log` or error logs (and avoid logging raw `:token` paths). Record `{ amountMinor, currency, sortOrder }` on `milestone.signed_off`, and `{ fromAmountMinor, toAmountMinor }` on price edits while editable.
- **UI contrast safety:** On `/p/[token]`, apply `brandColor` only via React `style={{ backgroundColor: brandColor }}` (never `<style>` interpolation) and compute readable light/dark foreground text contrast. Dashboard portal links open via plain `<a target="_blank" rel="noopener noreferrer">`.
- **Rate-limiting note:** Track edge/API throttling for `/api/public/portal/*` before public AWS launch (Phase 3 WAF/rate-limit).

## 6. Micro-Task Execution Plan (Strictly ≤ 2–4 Files / 1 Resource per Turn)

| Task | Scope | Files | Verify Command |
| :--- | :--- | :--- | :--- |
| **2.1** | Core schemas, helpers & unit tests | `packages/core/src/projects.ts`, `package.json`, `index.ts`, `schemas.ts` (4 error codes), `__tests__/projects.test.ts` | `pnpm --filter @hex/core test` |
| **2.2** | DB schema hardening + `0002_*.sql` | `packages/db/src/schema/crm.ts`, `drizzle/0002_*.sql` | `pnpm db:generate && pnpm --filter @hex/db typecheck` |
| **2.3a** | Agency project + milestone repo + tests | `packages/db/src/errors.ts`, `repositories/types.ts`, `repositories/project-repository.ts`, test | `pnpm --filter @hex/db test` |
| **2.3b** | Public portal repo + tests | `packages/db/src/repositories/portal-repository.ts`, `types.ts`, `index.ts`, test | `pnpm --filter @hex/db test` |
| **2.4a** | Pure Hono refactor (zero behavior change) | `routes/helpers.ts`, `routes/workspace.ts`, `routes/clients.ts`, `app.ts` | `pnpm --filter @hex/web test` |
| **2.4b** | Hono projects API + tests | `routes/projects.ts`, `app.ts`, `__tests__/projects-api.test.ts` | `pnpm --filter @hex/web test` |
| **2.4c** | Hono milestones API + tests | `routes/milestones.ts`, `app.ts`, `__tests__/milestones-api.test.ts` | `pnpm --filter @hex/web test` |
| **2.4d** | Hono public portal API + security headers + tests | `routes/public-portal.ts`, `app.ts`, `next.config.ts`, `__tests__/portal-api.test.ts` | `pnpm --filter @hex/web test` |
| **2.5** | UI Screen 1: `/dashboard/projects` + nav link | `app/dashboard/projects/page.tsx`, `components/projects-manager.tsx`, `dashboard-nav.tsx` | `pnpm --filter @hex/web typecheck` + live check |
| **2.6** | UI Screen 2: `/dashboard/projects/[id]` | `app/dashboard/projects/[id]/page.tsx`, `components/project-detail.tsx` | `pnpm --filter @hex/web typecheck` + live check |
| **2.7** | UI Screen 3: `/p/[token]` | `app/p/[token]/page.tsx`, `components/public-portal-view.tsx` | `pnpm --filter @hex/web typecheck` + live check |
| **2.8** | Final Gate: `security-audit`, `finops-review`, `pnpm verify` + live E2E | Spec status → `Implemented` | `pnpm verify` |

## 7. Acceptance Criteria & Tests

- [x] `@hex/core` unit tests for project/milestone Zod schemas, `int4` bounds, strict `YYYY-MM-DD` `dueDate`, single-line `signerName`, integer minor-unit summary helper, and token format regex
- [x] `0002_*.sql` inspected line-by-line (safe FK swap to `restrict`, zero dropped tables/columns, all `CHECK` constraints & indexes present)
- [x] `@hex/web` Hono tests covering: cross-tenant `clientId` `404`, TOCTOU `23503 → 404`, IDOR `404`, immutable `currency`/`clientId`, `PATCH {}` rejection, `dueDate`/`description` `null` clear, milestone lock `409`, pending-only delete `409`, agency recall `ready_for_review → in_progress` (`milestone.recalled`), agency blocked from `signed_off`, `completed`/`archived` mutation matrix, rotated/archived token `404`, missing/`null` `Origin` & `Sec-Fetch-Site: cross-site` `403`, cross-project `milestoneId` `404` (not `409`), malformed `:milestoneId` `400`, explicit `PublicPortalMilestoneDTO` projection, concurrent sign-off race `409`, `revisionNote` cleared on `signed_off`, non-PII `audit_log` terms, and security response headers
- [x] `security-audit` & `finops-review` checklists completed on final diff
- [x] `pnpm verify` exits `0` offline + live browser smoke check of all 3 screens

## 8. Confirmed Decisions

1. **Portal sign-off UX:** Typed full name + **Approve & Sign Off** (audit-logged timestamp, clears `revisionNote`) **and** **Request Changes** with feedback note (`ready_for_review → in_progress`).
2. **Currency behavior:** Defaults from `workspace_settings.defaultCurrency`, overridable on create, locked afterward; milestones automatically inherit `project.currency`.
3. **Portal token security:** 32-byte random `base64url` token + `owner`/`admin` **Rotate Portal Link** endpoint + strict `Origin`/`Content-Type`/clickjacking/`noindex` headers.
4. **Milestone immutability & delete:** Terms + `sortOrder` freeze in `ready_for_review`/`signed_off`; agency can recall `ready_for_review → in_progress`; hard-delete allowed only while `pending` (`owner`/`admin` only).
5. **Project lifecycle:** Starts in `active`; `completed`/`archived` transitions require `owner`/`admin`; `crm.ts` FKs hardened to `onDelete: 'restrict'`.
