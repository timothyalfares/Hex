# Spec 012: Guided Interactive Client Portal Demo (`/demo`)

- **Status:** Implemented
- **Phase:** Phase 3 (Conversion & Growth)
- **Date:** 2026-12-25

## 1. Goal & User Flow

High-intent visitors evaluating Hex can currently *watch* a 15-second walkthrough on `/` (`HeroDemoPlayer`), but cannot click through the real client sign-off, change-order, and invoice payment loop without creating an account. `/demo` gives them a **zero-signup, zero-database, guided 3-step interactive portal** built on Hex's real UI components and `@hex/core` domain math.

### Happy Path

1. Visitor clicks **Try interactive demo** on `/` (or opens `/demo` directly from a DM/email link).
2. `/demo` loads immediately on a realistic branded client portal (**Northstar Studio → Meridian Health — Website Redesign**, `$48,000 USD` base scope, with a subtle bundled studio mark).
3. A slim persistent **guided bar** sits above the portal showing:
   - **Step 1:** Approve the pending **Change Order** (`+$4,200 · +5 days` — *"Add Multi-Location Booking Page"*) → **Adjusted scope** KPI jumps live.
   - **Step 2:** Sign off **Milestone 2** (`$12,000` — *"Responsive UI & Design System"*) → type any name & confirm → status flips to `Signed off` and **Approved value** KPI updates.
   - **Step 3:** Open **Invoice `INV-1042`** → click **Simulate payment** → invoice flips to `Paid` (printable view works via `window.print()`, zero real Stripe redirect).
   - **Always available:** `Reset` button (restores initial state in 1 click) + `Start free 14-day trial` CTA → `/signup`.
   - All actions remain freely clickable (visitors may also decline a CO or request a revision on Milestone 2 — never locked into a rigid slideshow).
4. Once all 3 steps are complete (or via a subtle **Preview agency audit log** button at any time), a compact completion banner/drawer reveals the **timestamped audit trail** the agency automatically receives for those exact clicks + a clear **`Start free 14-day trial`** CTA.

## 2. Scope

- **In scope:**
  - Pure `@hex/core` or `@hex/web` demo fixture & state transition reducer (`apps/web/src/lib/demo-portal.ts`) using real `@hex/core/money`, `@hex/core/projects`, `@hex/core/change-orders`, and `@hex/core/states` validators (zero floating-point math, real immutable audit log array).
  - Thin optional `demoMode` / callback overrides on `PublicPortalView` and `PortalInvoiceView` so the demo reuses the exact production portal & invoice UI (no duplicated forked copy).
  - New route `/demo` (`apps/web/src/app/demo/page.tsx`) + client shell (`apps/web/src/components/interactive-demo-shell.tsx`) with:
    - Slim 3-step guided checklist bar (`Reset`, `Audit log`, `Start free trial` CTA).
    - In-page invoice preview overlay/view when clicking an invoice in `/demo` (never navigates to `/p/demo/...`).
    - Built-in local demo studio mark SVG in `public/` or inline component (no external image host needed).
  - Secondary hero CTA **Try interactive demo** linking to `/demo` on `apps/web/src/app/page.tsx` (keeping `#roi` accessible via the existing header/section).
  - Update `apps/web/src/app/robots.ts` to allow `/demo` (100% synthetic public fixture).
- **Out of scope:**
  - Any database table, migration, API route, email sending, or Stripe Checkout call.
  - Full dual-view agency dashboard editor (agency-side visibility is shown concisely via the live **Audit trail** drawer).
  - Multi-scenario selector, custom URL-persisted state, or analytics SDK installation.
  - Recorded marketing video (can be recorded *from* `/demo` once shipped).

## 3. Data Model Changes

**None (zero DB migration, zero backend writes).**
All state lives in React memory per browser tab and resets on refresh or clicking **Reset**.

## 4. API & Contracts

**No new API endpoints.**

Component adapter contract (additive, optional — live `/p/[token]` behavior is unchanged when omitted):
- `PublicPortalView`: optional `demoActions?: { onSignOffMilestone, onRequestRevision, onApproveChangeOrder, onDeclineChangeOrder, onOpenInvoice, onPayInvoice }` + `highlightedTarget?: 'change-order' | 'milestone' | 'invoice' | null` (adds a subtle focus ring to nudge the next checklist step).
- `PortalInvoiceView`: optional `onBack?: () => void` + `onSimulatePay?: () => void` (replaces `/p/[token]` link and Stripe checkout `fetch` when provided; button label reads **Simulate payment**).

## 5. Edge Cases & Security

- **Zero backend blast radius:** In demo mode, zero `fetch('/api/...')` calls are executed — bots cannot spam Postgres, Resend, Upstash, or Stripe.
- **No portal token leakage:** Demo never uses `/p/[token]` routes or real workspace IDs/emails; all copy uses synthetic names (`Northstar Studio`, `Meridian Health`).
- **Financial & state invariants:** Demo totals, deltas, and status transitions call `@hex/core/money`, `@hex/core/change-orders`, `@hex/core/projects`, and `@hex/core/states` (never hand-rolled float math).
- **No misleading payment state:** Payment button clearly reads **Simulate payment** and shows a subtle `"Demo mode — no card charged"` note inside the invoice view.
- **Keyboard & mobile usability:** Guided bar stacks cleanly on mobile viewports, `Reset` restores all 3 steps + clears audit entries, and `Print / Save PDF` works natively.
- **No broken link from `PublicPortalView`:** Invoice rows use a button invoking `demoActions.onOpenInvoice(invoiceId)` instead of navigating to `/p/[token]/invoices/[invoiceId]`.

## 6. Micro-Task Plan (for Execution After Approval)

1. **Task 12.1 (Demo state engine):** Create `apps/web/src/lib/demo-portal.ts` with synthetic fixture data + pure state reducer (milestone sign-off/revision, CO approve/decline, simulated invoice pay, audit log entries, step progress derivation) + Vitest unit tests (`apps/web/src/lib/__tests__/demo-portal.test.ts`).
2. **Task 12.2 (Additive portal/invoice props):** Add optional `demoActions` / `highlightedTarget` to `PublicPortalView` and optional `onBack` / `onSimulatePay` to `PortalInvoiceView` (zero behavior change on live `/p/[token]`).
3. **Task 12.3 (`/demo` route + CTA):** Build `apps/web/src/components/interactive-demo-shell.tsx` (slim 3-step bar, completion banner, live audit log drawer, invoice view switch), `apps/web/src/app/demo/page.tsx`, hero CTA on `apps/web/src/app/page.tsx`, and allow `/demo` in `apps/web/src/app/robots.ts`.

## 7. Acceptance Criteria & Tests

- [x] Unit tests in `apps/web/src/lib/__tests__/demo-portal.test.ts` cover fixture integrity, all state transitions, adjusted scope / approved value minor-unit math, audit entries, invalid transition guards, and reset behavior
- [x] Live `/p/[token]` and `/p/[token]/invoices/[invoiceId]` behavior stays unchanged (existing API & portal tests pass)
- [x] Zero network requests to `/api/*` or Stripe occur during `/demo` interactions
- [x] `Try interactive demo` button on `/` navigates cleanly to `/demo`
- [x] `pnpm verify` passes (`typecheck`, `lint`, `test`, `build`)
