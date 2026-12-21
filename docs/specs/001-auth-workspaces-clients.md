# Spec 001: Auth, Workspace Onboarding & Client Directory

- **Status:** Implemented
- **Phase:** Phase 1 (Slice 1)
- **Date:** 2026-12-21

## 1. Goal & User Flow

Establish multi-tenant authentication, workspace onboarding, workspace settings, and Hex's first end-to-end tenant-scoped domain module (Client Directory), plus the reusable Hono tenant-auth middleware and Better Auth hardening that every subsequent Phase 1–2 route will inherit.

### Happy Path

1. A new user visits `/signup`, creates an account (email + password via Better Auth), and is redirected to `/onboarding`.
2. On `/onboarding`, the user creates a workspace (`name`, normalized URL `slug`, default `currency` from `@hex/core/money`). Server-side `organizationHooks.afterCreateOrganization` automatically seeds the default `workspace_settings` row (`ON CONFLICT (organization_id) DO NOTHING`). The onboarding UI then applies the chosen `defaultCurrency` via `PATCH /api/v1/workspace/settings` (idempotent upsert).
   - **Recovery:** If `organization/create` succeeds but the settings update fails, `/onboarding` shows a retry state calling `PATCH /api/v1/workspace/settings` without creating a duplicate org.
   - Users signing in at `/login` or hitting `/dashboard` with zero organizations are redirected to `/onboarding`.
3. The user lands on `/dashboard/clients`, views the workspace's client list (with search and pagination), creates a client, edits client details, and hard-deletes an unused client (`owner` | `admin` only).
4. Workspace `owner` | `admin` users can manage workspace defaults (`defaultCurrency`, `brandColor`, `invoicePrefix`, `defaultTaxRateBps`) on `/dashboard/settings` (read-only for `member`).

## 2. Scope

- **In scope:**
  - Better Auth hardening in [auth.ts](../../apps/web/src/server/auth.ts):
    - `disableOrganizationDeletion: true` (prevents silent cascade deletes and dangling member sessions)
    - `beforeCreateOrganization` / `beforeUpdateOrganization` slug normalization, regex validation (`^[a-z0-9]+(?:-[a-z0-9]+)*$`), and reserved route blocklist (`api`, `auth`, `dashboard`, `login`, `signup`, `onboarding`, `p`, `settings`, `health`, `static`, `_next`)
    - `afterCreateOrganization` hook seeding default `workspace_settings` (`ON CONFLICT DO NOTHING`)
    - Explicit `trustedOrigins` configuration and fail-fast check if `BETTER_AUTH_SECRET` is missing in production
    - `nextCookies()` from `better-auth/next-js` added **last** in `plugins: [...]`
  - Better Auth client SDK (`apps/web/src/lib/auth-client.ts`) with `organizationClient()` plugin (no hardcoded `localhost:3000`)
  - Reconcile `drizzle-orm` to `^0.45.2` in [packages/db/package.json](../../packages/db/package.json) to match `better-auth@1.7.31` peer requirements
  - Shared lazy `getDb()` singleton injected into both Better Auth and `createApiApp(deps)` (single connection pool, zero eager DB connections at import / `next build` time)
  - Pages: `/signup`, `/login`, `/onboarding`, protected `/dashboard` layout shell, `/dashboard/clients`, and minimal `/dashboard/settings`
  - Reusable Hono middlewares: `csrf()` origin check on mutating `/api/v1/*` routes and `requireTenantSession` verifying live `member` record + multi-role parsing
  - Shared Zod schemas & pure helpers in `@hex/core` (explicit subpath export `@hex/core/schemas`, keeping `@hex/core` strictly `zod`-only)
  - Dedicated `workspace_settings` schema + `client` / `auth` integrity refinements + Drizzle migration `0001_*.sql` (via `db-migration` skill)
  - Drizzle repositories (`ClientRepository`, `WorkspaceSettingsRepository`) with atomic `db.transaction(...)` writes to `audit_log`
- **Out of scope:**
  - OAuth providers, password reset emails, and team member email invitations (later Phase 1 / Phase 2)
  - Projects, bookings, proposals, invoices, and public `/p/[token]` portal (Slices 2–4)
  - Custom workspace logo file upload (deferred until the Storage UI slice)
  - Org deletion/archival UI (disabled at the auth layer for Slice 1)

## 3. Data Model Changes

Reuses tables from [0000_ordinary_mephistopheles.sql](../../packages/db/drizzle/0000_ordinary_mephistopheles.sql) with the following integrity hardening (`0001_*.sql`):

1. **`packages/db/src/schema/crm.ts` (`client`):**
   - Replace `index('client_org_email_idx')` with `uniqueIndex('client_org_email_uidx').on(table.organizationId, table.email)`.
   - Add SQL `CHECK (email = lower(btrim(email)) AND length(email) > 0)` so case-insensitive uniqueness holds even for direct SQL/seed writes while preserving simple `ON CONFLICT (organization_id, email)`.
   - Add `.$onUpdate(() => new Date())` on `client.updatedAt`.
   - Note: **both** `project.clientId` ([crm.ts](../../packages/db/src/schema/crm.ts)) and `invoice.clientId` ([billing.ts](../../packages/db/src/schema/billing.ts)) use `onDelete: 'restrict'`, so deleting a client with either a linked project **or** a linked invoice (even without a project) fails cleanly (`23503` → `409 CLIENT_HAS_LINKED_RECORDS`).
2. **`packages/db/src/schema/workspace.ts` (`workspace_settings`, new file exported from `schema/index.ts`):**
   - `id`: `uuid` PK (`defaultRandom()`)
   - `organizationId`: `text` NOT NULL UNIQUE FK → `organization.id` (`onDelete: 'restrict'` to align with `audit_log` and `ledger_entry`)
   - `defaultCurrency`: `text` NOT NULL default `'USD'` with `CHECK (default_currency IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD'))`
   - `brandColor`: `text` NOT NULL default `'#0f172a'` with `CHECK (brand_color ~ '^#[0-9a-fA-F]{6}$')`
   - `invoicePrefix`: `text` NOT NULL default `'INV'` with `CHECK (invoice_prefix ~ '^[A-Z0-9-]{1,12}$')`
   - `defaultTaxRateBps`: `integer` NOT NULL default `0` with `CHECK (default_tax_rate_bps >= 0 AND default_tax_rate_bps <= 10000)`
   - `createdAt`, `updatedAt`: timestamps NOT NULL default `now()`, `updatedAt` with `.$onUpdate(() => new Date())`
3. **`packages/db/src/schema/auth.ts`:**
   - `member`: add `uniqueIndex('member_org_user_uidx').on(table.organizationId, table.userId)` and `index('member_user_idx').on(table.userId)` (queried on every API call by `requireTenantSession`).
   - `session`: add `index('session_user_idx').on(table.userId)`.
   - `invitation`: add `createdAt: timestamp('created_at').notNull().defaultNow()` to match Better Auth `1.7.31`.
4. **Pre-flight note for existing dev DBs:** Before applying `0001_*.sql` against a populated DB, verify no duplicate/mixed-case `(organization_id, lower(btrim(email)))` rows exist in `client` or duplicate `(organization_id, user_id)` rows in `member`.

## 4. API & Contracts

### Better Auth Routes (`/api/auth/*`)

Handled directly by Better Auth (email/password sign-up/in/out, `organization/create`, `organization/set-active`, `organization/list`). `organization/delete` is disabled. Never pass `@hex/core` Zod v3 schemas directly into Better Auth plugin internals (which use Zod v4).

### Standardized Error Envelope

All Hono `/api/v1/*` error responses return:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable message",
    "fieldErrors": { "email": ["Invalid email address"] }
  }
}
```

Standard codes: `UNAUTHORIZED` (`401`), `NO_ACTIVE_WORKSPACE` (`403`), `WORKSPACE_ACCESS_REVOKED` (`403`), `FORBIDDEN_ROLE` (`403`), `CSRF_FORBIDDEN` (`403`), `VALIDATION_ERROR` (`400`), `NOT_FOUND` (`404`), `DUPLICATE_EMAIL` (`409`), `CLIENT_HAS_LINKED_RECORDS` (`409`).

### Application Routes (Hono, all require `requireTenantSession` + `csrf()` on mutating methods)

| Method & Path | Role | Request / Query Schema (`.strict()`) | Response |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/workspace` | Any member | — | `200 { organization: { id, name, slug, logo, createdAt }, settings, roles: string[] }` (read-only, never mutates DB) |
| `PATCH /api/v1/workspace/settings` | `owner` \| `admin` | `UpdateWorkspaceSettingsSchema` (`.strict()`, non-empty object; `defaultCurrency?`, `brandColor?`, `invoicePrefix?` normalized uppercase, `defaultTaxRateBps?`) | `200 { settings }` (atomic upsert + `audit_log`) / `400` / `403` |
| `GET /api/v1/clients` | Any member | `ClientQuerySchema`: `q?` (trimmed, max `100`), `limit` (`1..100`, default `50`), `offset` (`0..100000`, default `0`; empty string rejected/defaulted, not coerced to `0`) | `200 { clients, total }` ordered deterministically by `createdAt DESC, id ASC` |
| `POST /api/v1/clients` | Any member | `CreateClientSchema` (`.strict()`; `name`, trimmed lowercase `email`, optional `company`/`phone`/`notes` with `"" → null`) | `201 { client }` / `400` / `409 DUPLICATE_EMAIL` |
| `GET /api/v1/clients/:id` | Any member | `:id` UUID param | `200 { client }` / `404 NOT_FOUND` |
| `PATCH /api/v1/clients/:id` | Any member | `:id` UUID param + `UpdateClientSchema` (`.strict()`, non-empty object; `undefined` leaves field unchanged, `null` or `""` clears nullable `company`/`phone`/`notes`) | `200 { client }` / `400` / `404` / `409 DUPLICATE_EMAIL` |
| `DELETE /api/v1/clients/:id` | `owner` \| `admin` | `:id` UUID param | `204` (empty body) / `403` / `404` / `409 CLIENT_HAS_LINKED_RECORDS` |

Malformed JSON bodies return `400 VALIDATION_ERROR` via centralized error handling, never `500`.

## 5. Edge Cases & Security

- **Cross-tenant isolation (IDOR):** Every `SELECT`, `UPDATE`, and `DELETE` filters explicitly by `and(eq(client.id, id), eq(client.organizationId, tenant.organizationId))`. Unknown body fields such as `organizationId` are **rejected with `400`** via `.strict()`. Cross-tenant UUID probes return `404`.
- **Revoked membership & multi-role parsing:** `requireTenantSession` queries the live `member` row for `(userId, activeOrganizationId)` on every API call. Because Better Auth `1.7.31` stores `member.role` as a comma-separated string (e.g., `"admin,member"`), role checks go through a pure `parseRoleList(raw)` helper in `@hex/core` (handling whitespace and multiple roles). Missing active org returns `403 NO_ACTIVE_WORKSPACE`; deleted `member` row returns `403 WORKSPACE_ACCESS_REVOKED` so the UI can route the user to pick another workspace.
- **CSRF protection:** Hono `csrf()` middleware validates `Origin` against configured `trustedOrigins` on all `POST`/`PATCH`/`PUT`/`DELETE` routes under `/api/v1/*`.
- **Search wildcard escaping:** Escape `\`, `%`, and `_` before building `ILIKE ... ESCAPE '\\'` patterns on `name`, `email`, and `company` (never scanning unbounded `notes`).
- **Server Component auth boundary:** Never rely solely on `dashboard/layout.tsx` (soft navigations skip layouts). Every protected Server Component page re-verifies session + live membership and calls repository/service helpers directly rather than internal HTTP `fetch('/api/v1/...')`.
- **Atomic transactions & `DrizzleQueryError` unwrapping:** All client and settings mutations write their `audit_log` row inside the **same `db.transaction(...)`**. `DELETE` uses `DELETE ... WHERE id = $1 AND organization_id = $2 RETURNING id` before inserting `client.deleted` so failed or concurrent deletes cannot emit phantom audit entries (double-delete returns `404`). A helper unwraps Postgres codes (`23505`, `23503`) from **`error.cause.code`** (how `drizzle-orm` wraps `postgres.js` errors) and logs only safe error metadata (never `error.params` PII).
- **Non-PII `audit_log` allowlist:** Because `audit_log` is immutable/append-only, `client.created` / `client.updated` / `client.deleted` record only `{ changedFields: string[] }` (never raw `email`, `phone`, `notes`, or deleted client snapshots). `workspace.settings_updated` records `{ before, after }` for non-PII configuration fields only.

## 6. Acceptance Criteria & Tests

- [x] `@hex/core` unit tests:
  - `CreateClientSchema`, `UpdateClientSchema` (`.strict()`, empty `{}`, `null` vs `undefined`, `"" → null`, lowercase email normalization), `ClientQuerySchema` (`""` not coerced to `0`, length/bounds caps)
  - `UpdateWorkspaceSettingsSchema` (hex color, uppercase `invoicePrefix`, `defaultTaxRateBps` `0..10000`, currency enum)
  - `parseRoleList` (`"owner"`, `"admin,member"`, `" owner "`, empty string)
  - `validateOrgSlug` (valid kebab-case, reserved route names rejected, uppercase/slashes rejected)
  - `escapeLikePattern` (`100%`, `a_b`, `c\d`)
- [x] `@hex/web` Hono route tests (`apiApp.request()` with injected mock session + in-memory repo):
  - `401 UNAUTHORIZED` and `403 NO_ACTIVE_WORKSPACE` / `WORKSPACE_ACCESS_REVOKED`
  - `403 FORBIDDEN_ROLE` for `member` on `PATCH /api/v1/workspace/settings` and `DELETE /api/v1/clients/:id` (plus multi-role `"admin,member"` allowed)
  - `403 CSRF_FORBIDDEN` for untrusted `Origin` on mutating requests
  - `400 VALIDATION_ERROR` for malformed JSON, empty `PATCH {}`, and client-supplied `organizationId`
  - `404 NOT_FOUND` on cross-tenant IDOR `GET`/`PATCH`/`DELETE`
  - `409 DUPLICATE_EMAIL` and `409 CLIENT_HAS_LINKED_RECORDS` (for **both** linked `project` and linked `invoice`)
  - `DrizzleQueryError`-shaped `{ cause: { code: '23505' | '23503' } }` unwrapping
  - Double-delete (`204` empty body → `404`) emitting exactly one `client.deleted` audit entry, and failed mutations emitting zero audit entries
  - `ILIKE` wildcard search & deterministic ordering, `PATCH` clearing nullable fields to `null`, missing `workspace_settings` recovery via `PATCH` upsert, and non-PII `audit_log` payload check
- [x] `security-audit` skill checklist completed on final implementation diff
- [x] `db-migration` skill checklist completed; `0001_*.sql` inspected line-by-line
- [x] UI pages (`/login`, `/signup`, `/onboarding`, `/dashboard/clients`, `/dashboard/settings`) compile cleanly and pass smoke check
- [x] `pnpm verify` exits `0` offline without requiring a live PostgreSQL instance

## 7. Confirmed Decisions

1. **Unique client email per workspace:** `uniqueIndex('client_org_email_uidx')` on `(organizationId, email)` + SQL `CHECK (email = lower(btrim(email)) AND length(email) > 0)`.
2. **Client deletion policy:** Hard-delete allowed for unreferenced clients (`owner` | `admin` only); `project.clientId` and `invoice.clientId` (`onDelete: 'restrict'`) return `409 CLIENT_HAS_LINKED_RECORDS`.
3. **Workspace settings storage & UI:** Dedicated `workspace_settings` table (`onDelete: 'restrict'`, SQL `CHECK` constraints) seeded in `afterCreateOrganization`, updated via atomic upsert `PATCH`, with a minimal `/dashboard/settings` page included in Slice 1.
4. **Hardening from independent review:** All 9 Must-Fix items folded in above (onboarding recovery, Better Auth deletion disable + slug guard + `nextCookies()`, `drizzle-orm ^0.45.2` alignment, Hono `csrf()`, `parseRoleList`, `member`/`session` indexes, `updatedAt.$onUpdate`, atomic `db.transaction` + `error.cause.code` unwrapping, non-PII `audit_log`).
