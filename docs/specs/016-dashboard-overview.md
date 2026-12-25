# Spec 016: Live `/dashboard` Scope & Cash Overview (`PF-012`)

- **Status:** Implemented
- **Phase:** Phase 2
- **Date:** 2026-12-26

## 1. Goal & User Flow

Replace the placeholder redirect in [apps/web/src/app/dashboard/page.tsx](file:///Users/timothyalfares/Documents/Projects/Hex/apps/web/src/app/dashboard/page.tsx) with a live **Scope & Cash Overview** command center so agencies immediately see where money is waiting, what scope was captured, and which client nudges or invoices to trigger next.

**Happy path:**
1. User signs in and lands on `/dashboard` (also linked as the first item **Overview** in `DashboardNav`).
2. **Brand-new workspace (`projectCount === 0 && invoiceCount === 0`):** renders an auto-detected **Get your studio ready** setup checklist (Add first client → Create project & milestone → Send first item for review → *Owners/Admins only:* Finish studio profile / connect Stripe payouts), plus a safe CTA to preview `/demo` (no fake rows inserted into immutable workspace tables).
3. **Active workspace (`projectCount > 0 || invoiceCount > 0`):** renders a compact one-line setup bar (if optional steps remain), **4 concise KPI cards** above the fold (grouped strictly by ISO currency — never summing across currencies), AR aging buckets (`1–30d` / `31–60d` / `60+d`), an unsent **draft invoices** nudge, and 3 prioritized action queues:
   - **Awaiting Client Sign-Off:** open-project milestones in `ready_for_review` and change orders in `sent`, ordered oldest-first, with age in days, aging severity (`≥ 7d` warning, `≥ 14d` critical), project/client context, deep link to the project, and inline `SendReminderButton` (reusing Spec 013 cooldown/audit logic).
   - **Approved & Unbilled Scope:** `signed_off` milestones and `approved` change orders where `billedInvoiceId IS NULL` and `amountMinor > 0` on non-archived projects, aging severity (`≥ 14d` warning, `≥ 30d` critical), grouped by currency with direct links to the project and signed receipt.
   - **Overdue Invoices:** invoices in `sent` (past UTC `dueDate` via `isInvoiceOverdueAt`) or `overdue`, ordered oldest due date first, with AR aging bucket (`days_1_30`, `days_31_60`, `days_61_plus`), severity (`> 30d` critical), link to `/dashboard/invoices/[id]`, and inline `SendReminderButton` for Owners/Admins only.
4. Clear queues show a calm **"All caught up"** confirmation card instead of awkward blank space.

## 2. Scope

- **In scope:**
  - Pure aggregation, aging, AR bucket, onboarding, and currency-bucket helpers in `@hex/core/dashboard` (integer minor units only via `@hex/core/money`, reusing `isInvoiceOverdueAt` and `canRemind*` from `@hex/core/reminders`).
  - Read-only, tenant-scoped `DashboardRepository.getOverview(organizationId, now)` in `@hex/db` (zero schema changes, zero migrations).
  - `GET /v1/dashboard/overview` Hono endpoint (authenticated, tenant-scoped, `Cache-Control: no-store`).
  - `/dashboard` Server Component screen + focused overview UI component reusing `SendReminderButton` and existing Hex design tokens, including auto-detected role-aware onboarding checklist for new workspaces and compact setup bar while incomplete.
  - Add **Overview** (`/dashboard`, exact-match active state) to `DashboardNav` and update brand logo link target from `/dashboard/projects` to `/dashboard`.
  - Surface **draft invoices** summary (count + totals by currency, link to `/dashboard/invoices?status=draft`) and **AR aging buckets** (`1–30d`, `31–60d`, `60+d`) when overdue invoices exist.
  - Include clear label context for **Collected (last 30 days)** and **Net Approved Change Orders** (all `approved` COs).
- **Out of scope:**
  - Database schema changes or materialized views (compute live from indexed tables).
  - Multi-currency FX conversion (amounts are always grouped per `CurrencyCode`).
  - Scheduled background reminder crons (manual nudges only; see `PF-009` follow-up).
  - Date-range filter pickers, revenue charts, or CSV export of the overview page.
  - Changing the post-login redirect or `DashboardNav` behavior for `/projects` / `/invoices` / `/clients` / `/settings`.

## 3. Data Model Changes

**None (zero DB migration).** Read-only queries against existing tables, all strictly filtered by `organizationId`:
- `project` (`project_org_status_idx`)
- `client` (`client_org_idx`)
- `milestone` (`milestone_org_idx`, `milestone_billed_invoice_idx`)
- `change_order` (`change_order_org_idx`, `change_order_billed_invoice_idx`)
- `invoice` (`invoice_org_status_idx`)
- `audit_log` (via existing `queryLatestReminderMap` on `audit_org_action_created_idx`)
- `workspace_settings` (`defaultCurrency` for ordering currency buckets)

**Query bounds:** Each action queue returns at most `20` items (plus exact total queue counts so the UI can show `"Showing 20 of N"` without unbounded payloads).

## 4. API & Contracts

### `GET /v1/dashboard/overview`
- **Auth:** Requires valid session + active `organizationId`. Readable by `owner`, `admin`, and `member` (matching existing `/v1/projects` and `/v1/invoices` read permissions).
- **Response headers:** `Cache-Control: no-store`.
- **Idempotency:** Safe read-only `GET`.
- **Response Zod schema (`DashboardOverviewSchema`):**
  ```ts
  type CurrencyTotal = { currency: CurrencyCode; amountMinor: number }

  type DashboardOverview = {
    generatedAt: string // ISO UTC timestamp
    defaultCurrency: CurrencyCode
    canRemindInvoices: boolean // derived from hasAdminRole(tenant.roles)
    onboarding: {
      clientCount: number
      projectCount: number
      milestoneCount: number
      invoiceCount: number
      hasSentOrApprovedItem: boolean
      hasBusinessProfile: boolean
      hasLogo: boolean
      stripeConnectActive: boolean
      firstProjectId: string | null
      isBrandNew: boolean // projectCount === 0 && invoiceCount === 0
    }
    counts: {
      activeProjects: number
      awaitingSignOff: number // milestones ready_for_review + COs sent (open projects)
      unbilledApproved: number // signed_off milestones + approved COs with billedInvoiceId IS NULL and amount > 0
      draftInvoices: number // draft invoices ready to review & send
      overdueInvoices: number // sent past UTC dueDate OR overdue
    }
    totals: {
      awaitingSignOffByCurrency: CurrencyTotal[]
      unbilledApprovedByCurrency: CurrencyTotal[]
      draftInvoicesByCurrency: CurrencyTotal[]
      overdueInvoicesByCurrency: CurrencyTotal[]
      outstandingInvoicesByCurrency: CurrencyTotal[] // all sent + overdue
      approvedChangeOrdersByCurrency: CurrencyTotal[] // approved CO amountDeltaMinor sum (net)
      collectedLast30DaysByCurrency: CurrencyTotal[] // paid invoices with paidAt >= now - 30d
    }
    overdueAging: Array<{
      bucket: 'days_1_30' | 'days_31_60' | 'days_61_plus'
      count: number
      totalsByCurrency: CurrencyTotal[]
    }>
    queues: {
      awaitingSignOff: Array<{
        kind: 'milestone' | 'change_order'
        id: string
        projectId: string
        projectTitle: string
        clientName: string
        title: string
        amountMinor: number // milestone.amountMinor or changeOrder.amountDeltaMinor
        daysDelta: number | null // null for milestone
        currency: CurrencyCode
        waitingSince: string // ISO timestamp (milestone.updatedAt or co.sentAt)
        ageDays: number
        severity: 'normal' | 'warning' | 'critical'
        lastRemindedAt: string | null
        canRemind: boolean
      }>
      unbilledApproved: Array<{
        kind: 'milestone' | 'change_order'
        id: string
        projectId: string
        projectTitle: string
        clientName: string
        title: string
        amountMinor: number
        currency: CurrencyCode
        approvedAt: string // ISO timestamp
        ageDays: number
        severity: 'normal' | 'warning' | 'critical'
        receiptHref: string
      }>
      overdueInvoices: Array<{
        id: string
        projectId: string | null
        projectTitle: string | null
        clientName: string
        invoiceNumber: string
        totalMinor: number
        currency: CurrencyCode
        dueDate: string | null // ISO timestamp
        daysOverdue: number
        agingBucket: 'days_1_30' | 'days_31_60' | 'days_61_plus'
        severity: 'normal' | 'warning' | 'critical'
        lastRemindedAt: string | null
        canRemind: boolean // false if no projectId/portal link or !canRemindInvoices
      }>
    }
  }
  ```

## 5. Edge Cases & Security

- **Cross-tenant isolation:** Every query (`project`, `client`, `milestone`, `change_order`, `invoice`, `audit_log`, `workspace_settings`) explicitly filters by `eq(table.organizationId, organizationId)`—never relying solely on joined FKs.
- **No PII leakage:** Action queues expose only `clientName` (no client emails, bank details, tokens, or `portalToken` values in the overview payload).
- **Role gating:** `canRemindInvoices` reflects `hasAdminRole(tenant.roles)`. Members still see overdue invoice summaries (matching `GET /v1/invoices`), while the reminder button is hidden and `POST /v1/invoices/:id/remind` remains `403` for members.
- **Monetary & currency safety:**
  - All sums use integer minor units (`addMoney` / integer accumulators from `@hex/core/money`).
  - Never merge different `CurrencyCode` values; return buckets ordered with `defaultCurrency` first, then alphabetical.
  - Negative `amountDeltaMinor` change orders (scope reductions) are summed accurately into net `approvedChangeOrdersByCurrency` and excluded from `unbilledApproved` (only items with `amountMinor > 0` are actionable unbilled triggers).
- **State consistency:**
  - Archived/completed projects are excluded from `awaitingSignOff` reminders via `canRemindMilestone` / `canRemindChangeOrder`.
  - Archived projects are excluded from `unbilledApproved` queue so stale archived work does not nag the studio.
  - Overdue invoices reuse `isInvoiceOverdueAt(status, dueDate, now)` (UTC calendar-day comparison) so `/dashboard`, `/dashboard/invoices`, and reminder emails always agree.
  - Void and draft invoices are excluded from `outstandingInvoices`, `overdueInvoices`, and `collectedLast30Days`.
  - Standalone invoices (`projectId === null`) appear in `overdueInvoices` with `canRemind: false` (since Spec 013 reminders require a project portal link).
- **Clock & hydration safety:** Compute `ageDays` and `daysOverdue` server-side from a single `now` timestamp passed into the repository/core helper so SSR and tests are deterministic.
- **Workspace switching:** Because `/dashboard` reads the active org from session on each dynamic render (`no-store`), switching workspaces cleanly refreshes the overview without stale cross-org data.

## 6. Micro-Task Plan

1. **Task 16.1 (`@hex/core`):** Add `packages/core/src/dashboard.ts` (Zod schemas + pure bucketing, aging, sorting, and capping helpers), export from `packages/core/src/index.ts`, and add `packages/core/src/__tests__/dashboard.test.ts`.
2. **Task 16.2 (`@hex/db`):** Add `packages/db/src/repositories/dashboard-repository.ts` (tenant-scoped live queries + `queryLatestReminderMap` integration), export from `packages/db/src/index.ts`, and add `packages/db/src/__tests__/dashboard-repository.test.ts`.
3. **Task 16.3 (`apps/web/src/server`):** Add `apps/web/src/server/routes/dashboard.ts` (`GET /v1/dashboard/overview`), wire into `apps/web/src/server/app.ts` and `services.ts` if needed, and add `apps/web/src/server/__tests__/dashboard.test.ts`.
4. **Task 16.4 (`apps/web/src/app`):** Replace the redirect in `apps/web/src/app/dashboard/page.tsx` with the live overview Server Component + `apps/web/src/components/dashboard-overview.tsx` + update `DashboardNav` to include **Overview**.
5. **Task 16.5 (Audit & Verify):** Run `security-audit` & `finops-review` checks against the diff, update `docs/product-feedback.md` (`PF-012` → Done) and `docs/architecture.md`, and pass `pnpm verify`.

## 7. Acceptance Criteria & Tests

- [ ] Pure unit tests in `@hex/core`: multi-currency isolation, `defaultCurrency` ordering, negative/zero CO handling, UTC `daysOverdue`/`ageDays` edge cases, queue cap at 20 with accurate total counts.
- [ ] Repository tests in `@hex/db`: strict `organizationId` scoping on every query, archived/completed exclusion rules, unbilled filter (`billedInvoiceId IS NULL`), `audit_log` reminder timestamp join, and empty-org baseline.
- [ ] API tests in `apps/web`: 401 unauthenticated, 200 for owner/admin/member with correct `canRemindInvoices` flag, `Cache-Control: no-store`, and no `email`/`portalToken` leakage in JSON response.
- [ ] UI smoke check: empty-state onboarding card, populated KPI cards + 3 queues, inline `SendReminderButton` cooldown update, responsive layout on mobile & desktop, active nav state on `/dashboard` (not sticking on `/dashboard/projects`).
- [ ] `pnpm verify` exits with code `0`.
