# Spec 013: One-Click Client Reminder Nudges (`PF-009` Part 1)

- **Status:** Implemented
- **Phase:** Phase 2 (Day-1 Sign-Off Loop)
- **Date:** 2026-12-25

## 1. Goal & User Flow

Today Hex sends a single email when a milestone flips to `ready_for_review`, a change order flips to `sent`, or an invoice is issued. If the client misses that email, agencies fall back to awkward manual chasing in Slack or email. This slice adds **one-click, audit-logged reminder nudges** directly on pending milestones, pending change orders, and unpaid invoices — with zero database migration.

*(Next planned slice: **Spec 014 — Deliverable / Preview Links** on milestones & change orders.)*

### Happy Path

1. Agency team member opens a **Project** (`/dashboard/projects/[id]`) or **Invoice** (`/dashboard/invoices/[id]`) where an item is waiting on the client:
   - Milestone with `status === 'ready_for_review'`
   - Change order with `status === 'sent'`
   - Invoice with `status === 'sent'` or `'overdue'` (including read-time overdue where `status === 'sent'` and `dueDate < today`)
2. Clicks **Send reminder** (optionally adding a short one-line note, max 500 chars, e.g., *"Quick bump before Friday's sprint review"*).
3. Server validates auth, tenant scoping, RBAC, email verification, eligible entity status, **24-hour per-item cooldown** (checked against `audit_log`), and **outbound email quota** (`checkOutboundEmailQuota`).
4. Server sends a clean branded reminder email pointing to the existing `/p/[token]` portal (or `/p/[token]/invoices/[invoiceId]` for invoices), using `EMAIL_PORT`.
5. Only after email delivery succeeds, server writes an append-only `audit_log` row (`milestone.reminder_sent`, `change_order.reminder_sent`, or `invoice.reminder_sent`) with non-PII metadata (`{ hasNote: boolean }`), and returns `{ sentAt, nextEligibleAt }`.
6. UI immediately updates the badge/button to **"Reminded today"** (or shows relative timestamp + disables until cooldown clears).

## 2. Scope

- **In scope:**
  - Pure `@hex/core/reminders` module (request Zod schema, entity enum, `REMINDER_COOLDOWN_MS = 24h`, eligibility helpers, `getReminderCooldownState`).
  - Pure reminder email builders in `@hex/core/emails` (`buildMilestoneReminderEmail`, `buildChangeOrderReminderEmail`, `buildInvoiceReminderEmail`) with HTML escaping, subject sanitization, and optional short note rendering.
  - Repository helper on `audit_log` (zero migration!) to fetch latest reminder timestamps per entity batch + append reminder audit entries, strictly scoped by `organizationId`.
  - Single cohesive API route module `apps/web/src/server/routes/reminders.ts`:
    - `POST /api/v1/projects/:id/milestones/:milestoneId/remind`
    - `POST /api/v1/projects/:id/change-orders/:changeOrderId/remind`
    - `POST /api/v1/invoices/:id/remind`
  - Expose `lastRemindedAt: string | null` on project detail (`milestones`, `changeOrders`, linked `invoices`) and invoice detail payloads.
  - Minimal **Send reminder** button + compact confirmation modal (with optional note field & cooldown state) on:
    - Project detail screen (`milestones` & `change_orders` rows)
    - Invoice detail screen (`sent` / `overdue` invoices)
- **Out of scope:**
  - Deliverable / preview links (scheduled as **Spec 014** right after this slice).
  - Scheduled / automatic cron reminders (`pg-boss` / Vercel Schedules — follow-up slice).
  - Custom email templates editor, SMS/Slack nudges, or CC/BCC lists.
  - Signed approval / change-order PDF certificates (`PF-010` — separate slice).
  - Adding reminder actions to `/demo`.

## 3. Data Model Changes

**None (zero DB migration).**

Reuses existing append-only `audit_log` table in [`packages/db/src/schema/billing.ts`](../../packages/db/src/schema/billing.ts), which already indexes `(organization_id, action, created_at)` and `(entity_type, entity_id)`:

- `entityType`: `'milestone' | 'change_order' | 'invoice'`
- `action`: `'milestone.reminder_sent' | 'change_order.reminder_sent' | 'invoice.reminder_sent'`
- `metadata`: `{ hasNote: boolean }` (strictly non-PII — never stores recipient email address or raw note text)
- `actorType`: `'user'`, `actorId`: `tenant.userId`

All cooldown lookups and inserts are explicitly scoped by `organizationId`.

## 4. API & Contracts

All 3 routes require:
- Valid session + active `organizationId`
- Active trial or subscription (existing billing guard on mutations)
- CSRF origin check (existing Hono middleware)
- Verified user email (`requireVerifiedEmailResponse` → `403 EMAIL_NOT_VERIFIED`)
- **RBAC:**
  - Milestone / Change-order reminders: `owner`, `admin`, or `member` (consistent with `ready_for_review` / `change_order.sent` transitions)
  - Invoice reminders: `owner` or `admin` only (`403 FORBIDDEN_ROLE` for `member`, consistent with `/v1/invoices/:id/issue`)

| Method | Path | Eligible Status | Body (`.strict()`) | Success |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/projects/:id/milestones/:milestoneId/remind` | `ready_for_review` (project not `completed`/`archived`) | `{ note?: string \| null }` | `200 { sentAt, nextEligibleAt }` |
| `POST` | `/api/v1/projects/:id/change-orders/:changeOrderId/remind` | `sent` (project not `completed`/`archived`) | `{ note?: string \| null }` | `200 { sentAt, nextEligibleAt }` |
| `POST` | `/api/v1/invoices/:id/remind` | `sent` or `overdue` | `{ note?: string \| null }` | `200 { sentAt, nextEligibleAt }` |

### Core Zod Contract (`@hex/core/reminders`)
- `SendReminderSchema`:
  ```ts
  z.object({
    note: optionalNullableText(500, 'Reminder note'),
  }).strict()
  ```
- Empty request body or `{}` is accepted (note is optional).
- Validation rule: reject control characters other than newline/tab via `optionalNullableText` (or single/clean multi-line plain text escaped strictly via `escapeHtml` before rendering into HTML email).

### Error Codes
- `400 VALIDATION_ERROR`: invalid UUID, malformed JSON, note > 500 chars, extra fields
- `402` (existing billing guard): expired trial / inactive subscription
- `403 EMAIL_NOT_VERIFIED`: sender email not verified
- `403 FORBIDDEN_ROLE`: `member` attempting invoice reminder
- `404 NOT_FOUND`: missing or cross-tenant entity
- `409 INVALID_STATE_TRANSITION`: entity not in an eligible status (e.g., `draft`, `pending`, `signed_off`, `approved`, `declined`, `paid`, `void`), or missing client email / portal token
- `429 RATE_LIMITED`: **24h per-entity cooldown active** OR **outbound email quota exceeded** (includes `Retry-After` header in seconds)
- `502` / `503`: email delivery failed (audit log is **not** written so the user can retry after fixing delivery)

### Extended Read Payloads
- `lastRemindedAt: string | null` (ISO-8601 UTC timestamp from latest matching `audit_log.created_at`) added to:
  - Project detail milestone items, change order items, and linked project invoices
  - Invoice detail response

## 5. Edge Cases & Security

- **Cross-tenant isolation:** Every lookup verifies `organizationId = tenant.organizationId` (and `projectId` match for milestones/change orders). Cooldown query filters `organizationId` + `entityType` + `entityId` + `action`.
- **Spam / harassment prevention (defense in depth):**
  1. `requireVerifiedEmailResponse` blocks unverified signups.
  2. Durable **24-hour per-entity cooldown** via `audit_log` (survives serverless restarts and multiple instances).
  3. Existing `checkOutboundEmailQuota` (per-recipient hourly cap, per-org daily cap, trial total cap) prevents blasting one client across many items.
- **No silent false-positive sends:** Unlike status-change best-effort notifications, manual reminders await `emailPort().sendEmail()` directly; on error, return `502` and skip writing the `audit_log` row so cooldown isn't falsely consumed.
- **Provider / race note:** Check cooldown before `sendEmail`, and reserve a short in-flight lock key via `RateLimitPort` (`remind:lock:<orgId>:<entityType>:<entityId>`, 1 limit / 60s) so double-clicking **Send reminder** simultaneously cannot send two emails before the first `audit_log` insert commits.
- **Note safety:** Escape `note` with `escapeHtml` in HTML body, include verbatim only in plain-text body, and never interpolate `note` into the email subject (preventing header injection / phishing subject spoofing).
- **Non-PII audit trail:** Record `{ hasNote: boolean }` only in `audit_log.metadata`. Never log recipient emails or error secrets.
- **Read-time `overdue` parity:** An invoice stored as `status = 'sent'` whose `dueDate < todayUtc` is eligible for reminder and renders **"Overdue invoice reminder"** copy in the email.
- **Voided / paid / signed-off race:** Server re-checks live DB status inside the handler right before sending — stale dashboard tabs get `409 INVALID_STATE_TRANSITION`.
- **No standalone invoice without portal link:** If an invoice has no `projectId` / `portalToken`, return `409` with a clear message (v1 invoices are always project-linked, and portal links are required for client payment/review).

## 6. Micro-Task Plan (After Approval)

1. **Task 13.1 (`@hex/core`):** Add `packages/core/src/reminders.ts` (schema, cooldown/eligibility helpers), reminder email builders in `packages/core/src/emails.ts`, and Vitest unit tests.
2. **Task 13.2 (`@hex/db`):** Add `ReminderRepository` (or `audit_log` reminder query/insert helpers) + batch `lastRemindedAt` hydration on project detail & invoice detail queries + unit tests. *(No schema migration.)*
3. **Task 13.3 (`apps/web` API):** Add `apps/web/src/server/routes/reminders.ts` (all 3 routes with RBAC, verified email, 60s in-flight lock, 24h cooldown, outbound email quota, non-PII audit log) + wire into `apiApp` + `apiApp.request()` tests.
4. **Task 13.4 (`apps/web` UI — Project Detail):** Add compact **Send reminder** modal/button + cooldown badge on `ready_for_review` milestones and `sent` change orders in `project-detail.tsx` / `project-change-orders.tsx`.
5. **Task 13.5 (`apps/web` UI — Invoice Detail):** Add **Send reminder** modal/button + cooldown badge on `sent` / `overdue` invoices in `invoice-detail.tsx`.
6. **Task 13.6 (Audits, Verify Gate & Walkthrough):** `security-audit`, `pnpm verify`, update `docs/architecture.md` & `docs/product-feedback.md`, and concise walkthrough.

## 7. Acceptance Criteria & Tests

- [x] Unit tests in `@hex/core` covering `SendReminderSchema`, cooldown eligibility (`< 24h`, `= 24h`, `> 24h`, `null`), status eligibility, and HTML escaping / subject safety on all 3 reminder email builders
- [x] DB repository tests verifying `organizationId` scoping, batch `lastRemindedAt` lookup, and non-PII `audit_log` insertion
- [x] API tests verifying:
  - `403 EMAIL_NOT_VERIFIED` for unverified users
  - `403 FORBIDDEN_ROLE` for `member` on invoice reminders (and allowed on milestone/CO reminders)
  - `404 NOT_FOUND` for cross-tenant IDs
  - `409 INVALID_STATE_TRANSITION` for ineligible statuses (`pending`, `signed_off`, `approved`, `declined`, `paid`, `void`, `draft`)
  - `429 RATE_LIMITED` + `Retry-After` for 24h cooldown, 60s double-click lock, and outbound email quota exceeded
  - Provider error returns `502` and does **not** record `audit_log`
  - Success sends email with `/p/[token]` link, writes `audit_log`, and returns `{ sentAt, nextEligibleAt }`
- [ ] UI smoke check on `/dashboard/projects/[id]` and `/dashboard/invoices/[id]` (manual click-through with running server)
- [x] `security-audit` pass + `pnpm verify` exits `0`
