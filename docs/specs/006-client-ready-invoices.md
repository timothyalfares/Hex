# Spec 006: Client-Ready Invoices & Studio Remittance Profile

- **Status:** Implemented
- **Phase:** Stage 2 (Slice 6 — Beta → Paid Production Readiness)
- **Date:** 2026-12-24

## 1. Goal & User Flow

Invoices today lack the legal/remittance details a real client (and tax authority) expects, and clients cannot open an invoice from the portal as a printable document. This slice makes invoices professional and compliant.

1. Agency owner/admin opens `/dashboard/settings` → **Business profile** and fills in legal name, ABN/Tax ID, address, payment terms (days), and optional bank/EFT instructions + invoice footer note.
2. When an invoice is issued, the profile is **snapshotted** onto the invoice so later profile edits never alter issued invoices.
3. Client opens `/p/[token]`, sees a linked list of the project's invoices, clicks one → `/p/[token]/invoices/[invoiceId]` shows a clean invoice view (issuer details, line items, tax, total, due date, bank details, Pay button if unpaid) with a Print / Save-as-PDF button.
4. Agency sees the same print-ready view in `/dashboard/invoices/[id]`.

## 2. Scope

- **In scope:**
  - `studio_profile` fields on workspace settings (legal name, tax ID label + value, address lines, country, payment terms days, bank details text, footer note).
  - Snapshot of issuer profile + due date onto `invoice` at issue time.
  - Pure `@hex/core` helpers: due-date calculation from terms, profile Zod schema, invoice display model.
  - Settings API (`PATCH /api/settings/business-profile`), portal invoice read endpoint, UI: settings form, portal invoice list + detail page, print stylesheet.
- **Out of scope:** PDF file generation/storage (print-to-PDF only), logo upload (Tier 2), multi-currency conversion, recurring invoices, credit notes, changing totals/tax math.

## 3. Data Model Changes

Migration via `db-migration` skill (`pnpm db:generate`), additive only, no destructive edits.

- `workspace_settings` (already unique per `organization_id`): add nullable `legal_name`, `tax_id_label` (default `'ABN'`), `tax_id`, `address_line1`, `address_line2`, `city`, `region`, `postal_code`, `country`, `bank_details` (text), `invoice_footer`; plus `payment_terms_days integer not null default 14` with CHECK `0..365`.
- `invoice`: add nullable `issuer_snapshot jsonb` (frozen profile at issue time) and `due_date timestamp` if not already present (check existing column first; reuse if so).
- No changes to money columns; all amounts remain integer minor units.

## 4. API & Contracts

- `PATCH /api/settings/business-profile` — session + role `owner|admin`; body `businessProfileSchema` (Zod, in `@hex/core`); scoped by session `organizationId`; writes `audit_log` (`workspace.profile_updated`).
- Existing invoice-issue service: compute `dueDate = issuedAt + paymentTermsDays` via `@hex/core`, write `issuerSnapshot` + `dueDate` in the same transaction as the status transition.
- `GET /api/public/portal/:token/invoices` and `/:invoiceId` — resolve tenant from `portalToken` first, then fetch invoices filtered by `organizationId` + `projectId`; exclude `draft`/`void` from client view; rate-limited by existing public middleware. Returns display model only (no internal IDs beyond invoice id, no ledger data).
- Dashboard invoice detail reuses the same display model, authenticated.

## 5. Edge Cases & Security

- Cross-tenant: portal invoice lookup must match token → project → org; unknown or mismatched invoiceId returns 404 (not 403).
- Draft/void invoices never exposed to clients; paid invoices show "Paid" and hide Pay button.
- Legacy invoices without `issuer_snapshot`: fall back to current profile (flagged as such) and never throw.
- Bank details and free-text fields rendered as escaped text only (no HTML); length limits enforced in Zod.
- Profile edits after issuing must not change issued invoices (snapshot test).
- Tax ID format is not validated beyond length/charset (jurisdiction-agnostic).
- Print CSS hides nav, Pay button, and ledger.

## 6. Acceptance Criteria & Tests

- [x] Unit tests in `@hex/core`: due-date calc (0, 14, 30 days, month/DST boundaries), profile schema bounds, display model with/without snapshot.
- [x] API tests: role gating on profile PATCH, cross-tenant portal invoice 404, draft/void hidden, snapshot immutability after profile edit.
- [ ] UI smoke: settings form saves; portal list → detail → print view renders (migration `0006` applied locally; manual browser check remaining).
- [x] `pnpm verify` passes.

## 7. Micro-Task Plan (checks deferred to the end)

Per the Tech Lead's token-saving directive, per-task checks are skipped; a single `pnpm verify` runs after task 6. Each task is still a separate turn with file links.

1. **Core:** profile schema, due-date helper, display model + unit tests (`packages/core`).
2. **DB:** schema columns + generated migration (`packages/db`).
3. **API (settings):** `PATCH /api/settings/business-profile` + audit log.
4. **API (invoice/portal):** snapshot on issue + portal invoice endpoints.
5. **UI (settings):** Business profile form.
6. **UI (portal/dashboard):** invoice list, detail, print view.
7. **Verify:** run `pnpm verify`, fix failures, set spec to Implemented, update `architecture.md`.
