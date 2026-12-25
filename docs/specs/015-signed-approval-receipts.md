# Spec 015: Signed Approval & Change-Order PDF Receipt (`PF-010`)

- **Status:** Implemented
- **Phase:** Phase 2 (Day-1 Sign-Off Loop)
- **Date:** 2026-12-25

## 1. Goal & User Flow

Today agencies and clients can print **invoices** to PDF, but there is no clean, printable **proof-of-approval receipt** for signed-off milestones or approved/declined change orders to attach to Xero, QuickBooks, legal files, or procurement tickets.

This slice adds a single branded, print-to-PDF **Approval Receipt** page — accessible from both the agency project page and the zero-login `/p/[token]` portal — with **zero DB migration, zero new API routes, and zero new dependencies**.

### Happy Path

1. A milestone reaches `signed_off`, or a change order reaches `approved` or `declined`.
2. A subtle **Receipt / PDF** link appears right next to the locked status badge on:
   - Agency project page (`/dashboard/projects/[id]`)
   - Client portal (`/p/[token]`)
3. Clicking it opens a clean, single-page printable certificate showing:
   - Branded studio header (studio logo + `brandColor` + workspace name)
   - Document badge: **Milestone Sign-Off Receipt**, **Change Order Approval Receipt**, or **Change Order Decline Record**
   - Deterministic reference code (e.g., `MS-A1B2C3D4` / `CO-E5F6A7B8` from item UUID prefix)
   - Project title, client name/company, item title & description
   - Commercial impact formatted in integer minor units via `@hex/core/money`:
     - Milestone: agreed milestone amount + currency + due date (if set)
     - Change order: signed price delta (`+$4,200.00` / `-$500.00` / `$0.00`) + timeline delta (`+5 days` / `No schedule change`)
   - Optional safe **Deliverable reference** link (`deliverableUrl` + label, printed with hostname/URL so it survives paper/PDF export!)
   - Formal sign-off block: typed **signer name**, **UTC timestamp**, and optional **decline note** (for declined COs)
   - Compact footer: `"Recorded in Hex immutable audit trail · Reference <ID>"`
4. Clicking **Print / Save PDF** invokes `window.print()` with clean `print:hidden` toolbar styling (mirroring `PortalInvoiceView`).

## 2. Scope

- **In scope:**
  - Single reusable printable component: `apps/web/src/components/approval-receipt-view.tsx` (branded header, `window.print()`, safe external deliverable link, exact minor-unit formatting via `@hex/core/money`).
  - **2 thin App Router pages** (no duplicate files per entity type!):
    - `/dashboard/projects/[id]/receipts/[kind]/[itemId]` (`kind` ∈ `'milestone' | 'change-order'`, session + `organizationId` scoped)
    - `/p/[token]/receipts/[kind]/[itemId]` (`kind` ∈ `'milestone' | 'change-order'`, `PORTAL_TOKEN_REGEX`, `PORTAL_GET_RATE_LIMIT`, `noindex/nofollow/nocache`, portal allowlist only)
  - Subtle **Receipt** links on signed-off milestones and approved/declined change orders in `project-detail.tsx`, `project-change-orders.tsx`, and `public-portal-view.tsx`.
  - Pure small receipt reference/type helper (`formatApprovalReceiptRef`) with unit test.
- **Out of scope:**
  - Server-side binary PDF rendering (`puppeteer` / `@react-pdf/renderer`), email attachments, or storing PDF files in object storage.
  - Cryptographic DocuSign-style PKI signatures (Hex records typed name + UTC timestamp + immutable `audit_log` row).
  - Receipts for unapproved items (`pending`, `in_progress`, `ready_for_review`, `draft`, `sent` return `404`).
  - Changing `/demo` (optional follow-up).

## 3. Data Model Changes

**None (zero DB migration).**
Reuses existing `DrizzleProjectRepository.findDetailById` (+ `workspaceSettings` brand color/logo) and `DrizzlePortalRepository.getByToken` — strictly scoped by `organizationId` (dashboard) or opaque `portalToken` (portal).

## 4. API & Contracts

**No new API endpoints.**

Server route params validated strictly:
- `kind`: `'milestone' | 'change-order'` (anything else → `notFound()`)
- `itemId`: valid UUID (`UuidParamSchema` → `notFound()`)
- Dashboard `id`: valid UUID (`UuidParamSchema` → `notFound()`)
- Portal `token`: `PORTAL_TOKEN_REGEX` (`notFound()`)
- Status guard:
  - `milestone`: must be `signed_off` (with non-null `signedOffAt` & `signedOffBy`) — else `notFound()`
  - `change-order`: must be `approved` (with `approvedAt` & `approvedBy`) or `declined` (with `declinedAt` & `declinedBy`) — else `notFound()`

## 5. Edge Cases & Security

- **Cross-tenant isolation:** Dashboard route resolves `tenant.organizationId` via `requirePageTenant()` and loads the project scoped to `tenant.organizationId`. Portal route resolves solely from `portalToken` (`archived` projects already return `null` → `404`).
- **Allowlist projection (portal):** Portal receipt never leaks `organizationId`, `projectId`, `client.email`, internal notes, or `draft` change orders.
- **Rate limiting & headers:** Portal receipt route reuses `portal:ssr:${ip}` rate limiter (`PORTAL_GET_RATE_LIMIT`) and `robots: { index: false, follow: false, nocache: true }`, matching `/p/[token]/invoices/[invoiceId]`.
- **Safe external links & contrast:** Uses `getReadableContrastColor(brandColor)` (hex-validated), `StudioLogoMark`, and `isSafeDeliverableUrl` (`rel="noopener noreferrer nofollow"`) before rendering any deliverable link.
- **Print fidelity:** Clean white background (`print:bg-white`), `print:hidden` navigation/print buttons, tabular monospace numbers, explicit UTC timestamps so prints match `audit_log` regardless of viewer timezone.

## 6. Micro-Task Plan (After Approval)

1. **Task 15.1 (Shared receipt view + helper):** Build `apps/web/src/components/approval-receipt-view.tsx` (reusable by both dashboard & portal) + small pure reference helper + unit test.
2. **Task 15.2 (Dashboard & portal receipt pages):** Add `/dashboard/projects/[id]/receipts/[kind]/[itemId]/page.tsx` and `/p/[token]/receipts/[kind]/[itemId]/page.tsx` (mirroring `/p/[token]/invoices/[invoiceId]/page.tsx`).
3. **Task 15.3 (Receipt links in UI + verify):** Add subtle **Receipt** links in `project-detail.tsx`, `project-change-orders.tsx`, and `public-portal-view.tsx`; run `security-audit`, update docs, and pass `pnpm verify`.

## 7. Acceptance Criteria & Tests

- [x] Unit test covering `formatApprovalReceiptRef` and receipt status eligibility
- [x] Unapproved / draft / invalid `kind` / invalid UUID / cross-tenant requests return `404`
- [x] Portal receipt applies rate limit, `noindex/nofollow/nocache`, and omits internal IDs & client email
- [ ] Receipt renders cleanly on screen and print (`window.print()` hides toolbar — manual browser print check)
- [x] `security-audit` pass + `pnpm verify` exits `0`
