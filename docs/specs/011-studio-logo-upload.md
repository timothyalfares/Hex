# Spec 011: Studio Logo Upload & Branded Surface Rendering

- **Status:** Implemented
- **Phase:** Phase 3 (Tier 2 Polish)
- **Date:** 2026-12-25

## 1. Goal & User Flow

Agencies currently brand their client portal and invoices with `brandColor` only. Adding a **studio logo upload** upgrades every client-facing touchpoint (client portal, invoices, print-to-PDF, and dashboard nav) with zero database migration by reusing the existing `organization.logo` column and `StoragePort`.

### Happy Path

1. Workspace `owner` or `admin` opens **Settings** (`/dashboard/settings`) → **Branding / Studio logo**.
2. User uploads a `PNG`, `JPEG`, or `WebP` image (≤ **2 MB**). Server validates magic bytes, generates an immutable tenant-scoped key (`orgs/<organizationId>/logo-<uuid>.<ext>`), stores it via `StoragePort`, updates `organization.logo`, deletes the previous managed object best-effort, and logs `organization.logo_updated` in `audit_log`.
3. Uploaded logo immediately renders on:
   - **Settings** preview card (with **Replace** and **Remove** controls)
   - **Client portal** header (`/p/[token]`)
   - **Portal & dashboard invoices + print-to-PDF** (`/p/[token]/invoices/[invoiceId]`, `/dashboard/invoices/[id]`)
   - **Dashboard nav** workspace header
4. Clicking **Remove** clears `organization.logo`, deletes the managed object best-effort, and logs `organization.logo_removed`. All surfaces fall back cleanly to the studio name text / existing `brandColor` header.

## 2. Storage Backend Choice

| Option | Status on Current Hex Setup | Recommendation |
| :--- | :--- | :--- |
| **Neon Object Storage** | **Blocked on current project** (`frosty-forest-83997932` is in **`aws-ap-southeast-2` / Sydney**; live API confirms Neon Object Storage is only in `aws-us-east-2`, `aws-us-east-1`, `aws-eu-central-1`, `aws-ap-southeast-1`) | Revisit only if DB moves regions |
| **Vercel Blob (`public`)** | Ready on existing Vercel project `hex`; includes global CDN + `BLOB_READ_WRITE_TOKEN` (or connected OIDC) | **Selected for v1** behind `StoragePort` |
| **Local disk (`LocalStorageAdapter`)** | Already implemented in `packages/adapters/src/storage/local-storage.ts` | Used in local dev / tests |

> **AWS decoupling preserved:** `apps/web` and `packages/core` never import `@vercel/blob`. `VercelBlobStorageAdapter` lives in `packages/adapters` and implements `StoragePort`, so swapping to S3, R2, or Neon Object Storage later is a single adapter change.

## 3. Scope

- **In scope (v1):**
  - Pure `@hex/core` logo validation module (`magic bytes`, allowed MIME/extensions `png`/`jpeg`/`webp`, `2 MB` cap, tenant-scoped key builder, trusted URL check).
  - Optional `getPublicUrl?(key: string)` + `putObject` returning `{ key, url? }` (backwards-compatible extension of `StoragePort`).
  - `VercelBlobStorageAdapter` in `packages/adapters` + `STORAGE_DRIVER=vercel-blob|local` factory in `apps/web/src/server/services.ts` (plus non-prod local file route so dev works end-to-end).
  - `POST /api/v1/workspace/logo` and `DELETE /api/v1/workspace/logo` + locking down direct `logo` writes on Better Auth `/organization/update` (preventing arbitrary third-party tracking URLs).
  - Settings upload/preview/remove UI on `/dashboard/settings`.
  - Render `workspace.logo` (with clean fallback to text/initial) on `/p/[token]`, `/p/[token]/invoices/[invoiceId]`, `/dashboard/invoices/[id]`, and dashboard nav.
- **Out of scope (v1):**
  - **Email header logos** (follow-up `Spec 011b` — Outlook desktop lacks WebP support, ignores CSS `max-height`/`object-fit`, dark `#003441` email header needs a light badge for dark transparent PNGs, and remote images are often blocked by default).
  - **SVG uploads** (excluded to prevent stored XSS on public portals).
  - Image cropping / resizing / background removal UI.
  - White-label custom domains or favicons per studio.

## 4. Data Model Changes

**None (zero DB migration).**
- Reuses `organization.logo` (`text`, nullable) in `packages/db/src/schema/auth.ts`.
- Stores the **immutable versioned public HTTPS URL** returned by the active storage adapter (or local dev route URL in non-production), ensuring browser/CDN caching never serves stale logos after replace.
- All queries and mutations remain scoped by `organizationId`.

## 5. API & Contracts

| Method | Path | Auth & Guards | Details |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/workspace/logo` | Session + `owner`/`admin` + active trial/sub | `multipart/form-data` with field `file` (`PNG`/`JPEG`/`WebP`, ≤ `2 MB`). Returns `{ logo: string }`. |
| `DELETE` | `/api/v1/workspace/logo` | Session + `owner`/`admin` + active trial/sub | Clears `organization.logo`, deletes managed blob best-effort. Returns `{ logo: null }`. |
| `GET` | `/api/public/logos/[orgId]/[filename]` | Dev/local driver only (`404` when `STORAGE_DRIVER=vercel-blob`) | Validates strict filename regex (`^logo-[0-9a-f-]{36}\.(png|jpg|webp)$`) and serves bytes from `LocalStorageAdapter` with `nosniff`. |

Existing payloads extended with `logo: string | null`:
- `GET /api/public/portal/:token` (`workspace.logo`)
- `PublicPortalInvoiceDetail.workspace.logo`
- Dashboard invoice detail (`workspace.logo`)
- `GET /api/v1/workspace` already returns `organization.logo`.

## 6. Edge Cases & Security

- **No SVG / HTML / polyglot files:** Sniff binary magic bytes (`PNG`: `89 50 4E 47 0D 0A 1A 0A`, `JPEG`: `FF D8 FF`, `WebP`: `RIFF....WEBP`). Reject mismatches regardless of `Content-Type` header or filename extension.
- **Size & body limit:** Reject files `> 2 * 1024 * 1024` bytes (`413`) and non-multipart requests (`400`).
- **Tenant isolation:** Key is always server-generated as `orgs/${tenant.organizationId}/logo-${crypto.randomUUID()}.${ext}`; client filename is ignored. Deleting the previous logo only runs if its URL matches the active org's prefix.
- **Block untrusted third-party logo URLs:** Reject direct `logo` updates in Better Auth `beforeUpdateOrganization` (`api-only` guard, matching `teamApiOnly()`), and validate `logo` before rendering (`https:` on configured blob host, or same-origin dev route in non-prod).
- **Safe failure on replace/delete:** Update DB pointer first, then delete the old object best-effort (never leave a broken logo URL pointing at a deleted blob if the DB update fails).
- **Contrast & print safety:** Render logos inside a neutral container (`bg-white` / `rounded-md` with `object-contain`) on colored portal headers so dark transparent PNGs stay visible on dark `brandColor` values, and keep the studio name visible alongside the mark.
- **Audit trail:** Record `organization.logo_updated` (with `{ mimeType, sizeBytes }`) and `organization.logo_removed` in `audit_log`.

## 7. Micro-Task Plan (for Execution After Approval)

1. **Task 11.1 (`@hex/core`):** Logo validation helpers (magic-byte sniffing, size check, key builder, safe URL check) + `StoragePort` extension + unit tests.
2. **Task 11.2 (`@hex/adapters`):** `VercelBlobStorageAdapter` (using `@vercel/blob`) + unit tests with mocked SDK.
3. **Task 11.3 (`@hex/db`):** `updateOrganizationLogo` repo method (with `audit_log`) + extend portal/invoice workspace selects to include `logo`.
4. **Task 11.4 (`apps/web` API):** `getStoragePort()` factory, `POST`/`DELETE /api/v1/workspace/logo`, dev local logo route, Better Auth `beforeUpdateOrganization` logo guard + API tests.
5. **Task 11.5 (`apps/web` UI):** Settings logo uploader + rendering on `/p/[token]`, portal invoice, dashboard invoice, and dashboard nav.

## 8. Acceptance Criteria & Tests

- [x] Unit tests in `@hex/core` cover PNG/JPEG/WebP magic bytes, SVG/spoofed MIME rejection, `> 2 MB` rejection, and URL/prefix guards
- [x] Unit tests in `@hex/adapters` cover `VercelBlobStorageAdapter` put/delete/public URL
- [x] API tests cover 403 for `member`, 402 for expired trial, invalid file rejection, replace cleanup order, cross-tenant key isolation, and audit log rows
- [x] UI wired on Settings, `/p/[token]`, portal invoice, dashboard invoice/PDF, and dashboard nav (both with logo and fallback)
- [x] `pnpm verify` passes (`typecheck`, `lint`, `test`, `build`)
