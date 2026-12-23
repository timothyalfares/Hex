# Spec 004: Triggered Invoicing, Stripe Checkout & Double-Entry Ledger

- **Status:** Implemented
- **Phase:** Phase 1 (Slice 4)
- **Date:** 2026-12-23

## 1. Goal & User Flow

Close the cash-collection loop on Hex's core wedge ([ADR-0003](../adr/0003-milestone-change-order-wedge.md)): once a client signs off a milestone or approves a scope-creep change order in `/p/[token]`, the agency can generate a numbered, tax-accurate invoice in one click, post a balanced double-entry ledger journal, collect payment directly via **Stripe Checkout** inside the existing zero-login portal (or record manual bank/wire payment), void unpaid invoices safely with reversing journal entries, and export clean CSV + print-to-PDF records.

### Happy Path

1. Agency opens `/dashboard/projects/[id]` and clicks **Generate invoice** (available when unbilled `signed_off` milestones or `approved` change orders exist).
2. Reviews the pre-selected unbilled `signed_off` milestones and `approved` change orders (negative scope credits included as discount line items), optional `dueDate`, `taxRateBps` (defaults from `workspace_settings`), and optional `notes`.
3. Clicks **Create draft** → atomically locks the project & selected rows (`FOR UPDATE`), reserves the next sequential invoice number (`INV-0001`), stamps `billedInvoiceId` on each selected milestone/change order (preventing double-billing), computes `subtotalMinor`, `taxMinor`, and `totalMinor` via `@hex/core/money`, and creates `invoice` (`status: 'draft'`) + immutable `invoice_item` snapshot rows.
4. `owner`/`admin` clicks **Issue invoice** → transitions `draft → sent`, stamps `issuedAt`, and posts a balanced `journalGroupId` in `ledger_entry` (`DR accounts_receivable`, `CR revenue`, `CR tax_payable` if `taxMinor > 0`). *(If `totalMinor === 0`, immediately marks `paid` with `paidAt` and skips Stripe Checkout.)*
5. Client opens the existing `/p/[token]` portal and sees the **Invoices** section (`draft` invoices stay hidden). For any `sent` or `overdue` invoice with `totalMinor > 0`, client clicks **Pay with Stripe** → creates a Stripe Checkout Session via `PaymentPort` and redirects to Stripe's hosted checkout.
6. Stripe sends signed `checkout.session.completed` webhook to `POST /api/webhooks/stripe` → verifies raw-body signature, checks `payment.idempotencyKey` (`stripe:event:<event.id>`), inserts succeeded `payment`, transitions invoice `sent/overdue → paid`, stamps `paidAt`, posts balanced settlement journal (`DR cash`, `CR accounts_receivable`), and appends non-PII `invoice.paid` to `audit_log`.
7. Alternatively, an `owner`/`admin` can click **Mark paid** (for bank transfer/wire) or **Void invoice** (unpaid `draft`/`sent`/`overdue` only: releases `billedInvoiceId = null` so items can be re-billed, and posts reversing `ledger_entry` rows if previously `sent`/`overdue`).
8. Agency views `/dashboard/invoices` and `/dashboard/invoices/[id]` with **Print / Save PDF** (`@media print` styling — zero S3/Chromium dependency for Zero-AWS MVP) and **Export CSV**.

## 2. Scope

- **In scope:**
  - `PaymentPort` in `@hex/core/ports` + `StripePaymentAdapter` and `MockPaymentAdapter` in `packages/adapters`
  - Pure invoice & double-entry ledger math in `@hex/core/invoices` (`buildInvoiceTotals`, `buildIssuedJournalEntries`, `buildVoidReversalEntries`, `buildPaymentJournalEntries`, `assertBalancedJournal`, `escapeCsvCell`)
  - Schema hardening + `0004_*.sql` migration (`nextInvoiceSeq`, `billedInvoiceId`, `sourceType`/`sourceId`, `journalGroupId`, partial unique index on `payment`, SQL `CHECK` constraints)
  - Authenticated invoice API (`/api/v1/invoices*`, `/api/v1/projects/:id/invoices`, CSV export)
  - Public portal invoice listing (non-draft only) + Stripe Checkout session creation
  - Raw-body signed Stripe webhook (`POST /api/webhooks/stripe`) with idempotent reconciliation
  - Agency UI: `/dashboard/invoices`, `/dashboard/invoices/[id]` (with print-to-PDF view), and **Generate invoice** drawer/modal on `/dashboard/projects/[id]`
  - Public portal UI: **Invoices** section with **Pay with Stripe** inside `/p/[token]`
- **Out of scope:**
  - Partial / installment payments or split tenders (full invoice balance only)
  - Stripe Connect marketplace onboarding / platform fee splits (single workspace `STRIPE_SECRET_KEY` in MVP; Connect deferred to Phase 2+)
  - Automated invoice email sending / overdue reminders via Resend (Slice 5)
  - Server-side PDF generation / S3 archiving (`pdfStorageKey` remains unused in Zero-AWS MVP)
  - Refund orchestration & Xero/QuickBooks sync (Phase 4)

## 3. Data Model Changes (`0004_*.sql`)

All existing billing tables are empty — safe `ALTER TABLE` with zero data loss.

1. **`workspace_settings`** ([crm.ts](../../packages/db/src/schema/crm.ts)):
   - Add `nextInvoiceSeq: integer('next_invoice_seq').notNull().default(1)`
   - `CHECK`: `workspace_settings_next_invoice_seq_chk`: `next_invoice_seq >= 1`
2. **`milestone` & `change_order`** ([crm.ts](../../packages/db/src/schema/crm.ts)):
   - Add `billedInvoiceId: uuid('billed_invoice_id').references(() => invoice.id, { onDelete: 'restrict' })` (nullable; cleared to `NULL` only when an unpaid invoice is voided)
   - Indexes: `milestone_billed_invoice_idx`, `change_order_billed_invoice_idx`
3. **`invoice`** ([billing.ts](../../packages/db/src/schema/billing.ts)):
   - Add `notes: text('notes')`, `voidedAt: timestamp('voided_at')`
   - Index: `index('invoice_project_idx').on(table.projectId)`
   - `CHECK` constraints:
     - `invoice_status_chk`: `status IN ('draft', 'sent', 'paid', 'overdue', 'void')`
     - `invoice_currency_chk`: `currency IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`
     - `invoice_tax_rate_bps_chk`: `tax_rate_bps BETWEEN 0 AND 10000`
     - `invoice_amounts_non_negative_chk`: `subtotal_minor >= 0 AND tax_minor >= 0 AND total_minor >= 0`
     - `invoice_total_sum_chk`: `total_minor = subtotal_minor + tax_minor`
4. **`invoice_item`** ([billing.ts](../../packages/db/src/schema/billing.ts)):
   - Add `sourceType: text('source_type').notNull().default('custom')`, `sourceId: uuid('source_id')`
   - `CHECK` constraints:
     - `invoice_item_source_type_chk`: `source_type IN ('milestone', 'change_order', 'custom')`
     - `invoice_item_quantity_positive_chk`: `quantity > 0`
     - `invoice_item_line_total_chk`: `line_total_minor = quantity * unit_price_minor`
5. **`payment`** ([billing.ts](../../packages/db/src/schema/billing.ts)):
   - Partial unique index: `uniqueIndex('payment_provider_ref_uidx').on(table.provider, table.providerRef).where(sql\`provider_ref IS NOT NULL\`)`
   - `CHECK` constraints:
     - `payment_status_chk`: `status IN ('pending', 'succeeded', 'failed', 'refunded')`
     - `payment_currency_chk`: `currency IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`
     - `payment_amount_positive_chk`: `amount_minor > 0`
6. **`ledger_entry`** ([billing.ts](../../packages/db/src/schema/billing.ts)):
   - Add `journalGroupId: uuid('journal_group_id').notNull()`
   - Index: `index('ledger_journal_group_idx').on(table.journalGroupId)`
   - `CHECK` constraints:
     - `ledger_entry_type_chk`: `entry_type IN ('debit', 'credit')`
     - `ledger_account_code_chk`: `account_code IN ('accounts_receivable', 'cash', 'revenue', 'tax_payable')`
     - `ledger_currency_chk`: `currency IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`
     - `ledger_amount_positive_chk`: `amount_minor > 0`

## 4. Ports, API & Contracts

New `ApiErrorCode` values in `@hex/core/schemas`: `ALREADY_BILLED` (`409`), `INVOICE_TOTAL_NEGATIVE` (`409`), `PAYMENT_UNAVAILABLE` (`503`).

### `PaymentPort` (`@hex/core/ports`)

```ts
export interface CreateCheckoutSessionInput {
  organizationId: string
  invoiceId: string
  invoiceNumber: string
  amountMinor: number
  currency: CurrencyCode
  customerEmail?: string
  successUrl: string
  cancelUrl: string
  idempotencyKey: string
}

export interface CheckoutSessionResult {
  sessionId: string
  checkoutUrl: string
}

export interface VerifiedPaymentWebhookEvent {
  eventId: string
  type: 'checkout.session.completed' | 'checkout.session.expired' | 'ignored'
  sessionId?: string
  paymentIntentId?: string
  amountMinor?: number
  currency?: CurrencyCode
  organizationId?: string
  invoiceId?: string
}

export interface PaymentPort {
  createCheckoutSession(input: CreateCheckoutSessionInput): Promise<CheckoutSessionResult>
  verifyWebhookEvent(rawBody: string, signatureHeader: string): VerifiedPaymentWebhookEvent
}
```

### Pure Domain Helpers (`@hex/core/invoices`)

- `buildInvoiceTotals(items, taxRateBps, currency)`: sums integer `lineTotalMinor` (allowing negative `change_order` credit lines), enforces `subtotalMinor >= 0` (`INVOICE_TOTAL_NEGATIVE`), computes `taxMinor = calculateTaxMinor(subtotalMinor, taxRateBps)`, returns `{ subtotalMinor, taxRateBps, taxMinor, totalMinor, currency }`.
- `buildIssuedJournalEntries(invoice, journalGroupId)`: returns balanced `ledger_entry` rows (`DR accounts_receivable totalMinor`, `CR revenue subtotalMinor`, optional `CR tax_payable taxMinor`). Skips zero-amount rows when `totalMinor === 0`.
- `buildVoidReversalEntries(originalEntries, journalGroupId)`: flips every `debit ↔ credit` for exact audit-safe reversal.
- `buildPaymentJournalEntries(payment, journalGroupId)`: returns balanced `DR cash amountMinor`, `CR accounts_receivable amountMinor`.
- `assertBalancedJournal(entries)`: enforces single currency and `sum(debit) === sum(credit)` using `BigInt`.
- `escapeCsvCell(value)`: neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`) and RFC 4180 quotes.

### Authenticated Agency Routes (`/api/v1/*`, `requireTenantSession` + `csrf()`)

| Method & Path | Role | Rules | Response |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/invoices` | Any | Scoped by `organizationId`, optional `status`/`projectId` filters + pagination | `200 { invoices, summary }` |
| `GET /api/v1/invoices/:id` | Any | Scoped by `organizationId`; includes `items`, `payments`, `ledgerEntries` | `200 { invoice, items, payments, ledgerEntries }` / `404` |
| `POST /api/v1/projects/:id/invoices` | Any | `.strict()`: `{ milestoneIds, changeOrderIds, dueDate?, taxRateBps?, notes? }`; at least 1 source ID; all selected items must belong to project, be `signed_off`/`approved`, and have `billedInvoiceId IS NULL`; enforces `subtotalMinor >= 0` | `201 { invoice, items }` / `400` / `404` / `409` |
| `POST /api/v1/invoices/:id/issue` | `owner` \| `admin` | `draft → sent` (+ balanced AR/revenue/tax journal); `$0` invoice immediately marks `paid` | `200 { invoice }` / `403` / `404` / `409` |
| `POST /api/v1/invoices/:id/mark-paid` | `owner` \| `admin` | `.strict()`: `{ reference? }` (manual bank/wire); `sent`/`overdue → paid`, inserts `payment` (`provider: 'manual'`, `idempotencyKey`), posts cash/AR journal | `200 { invoice, payment }` / `403` / `404` / `409` |
| `POST /api/v1/invoices/:id/void` | `owner` \| `admin` | `draft`/`sent`/`overdue → void` (`paid` blocked); clears `billedInvoiceId = null` on linked rows; posts reversing journal if previously `sent`/`overdue` | `200 { invoice }` / `403` / `404` / `409` |
| `GET /api/v1/invoices/export.csv` | `owner` \| `admin` | Formula-safe CSV export scoped by `organizationId`, `Cache-Control: no-store` | `200 text/csv` / `403` |

### Public Client Portal Routes (`/api/public/portal/*`, zero session cookie)

- `GET /api/public/portal/:token` extends response with `invoices` (explicit `PublicPortalInvoiceDTO` allowlist, **hiding `draft` rows**, stripping `organizationId`/`pdfStorageKey`).
- `POST /api/public/portal/:token/invoices/:invoiceId/checkout`:
  - Same strict Spec 002 §5 guard order (Origin → JSON → 16 KB → `:token` `404` → UUID `400`).
  - Requires `invoice.status IN ('sent', 'overdue')` and `invoice.totalMinor > 0` (`409` otherwise).
  - Returns `200 { checkoutUrl }` (or `503 PAYMENT_UNAVAILABLE` if Stripe isn't configured).

### Stripe Webhook Route (`/api/webhooks/stripe`, zero session cookie)

- Verifies `Stripe-Signature` against raw request body via `PaymentPort.verifyWebhookEvent` (`400` on invalid/missing signature).
- Reads `event.organizationId` & `event.invoiceId` from signed metadata; verifies `invoice` belongs to `organizationId`, `amountMinor === invoice.totalMinor`, and `currency === invoice.currency`.
- Idempotent via `payment.idempotencyKey = "stripe:event:" + event.eventId`: duplicate deliveries return `200 { received: true, duplicate: true }` without double-posting `ledger_entry` or throwing.

## 5. Edge Cases, FinOps & Security

- **Double-billing prevention:** Inside `db.transaction`, lock `project`, `milestone`, and `change_order` rows `FOR UPDATE`; verify `billedInvoiceId IS NULL` and status is `signed_off`/`approved`; throw `409 ALREADY_BILLED` if already linked.
- **Credit-offset floor:** Selected credits may reduce `subtotalMinor` down to `0`, never negative (`409 INVOICE_TOTAL_NEGATIVE`). In addition, prevent invoicing a standalone negative credit without offsetting positive milestones/add-ons.
- **`$0` invoice fast-path:** If `totalMinor === 0`, issuing marks the invoice `paid` immediately with zero Stripe Checkout session and no zero-value `payment`/`ledger_entry` rows.
- **Sequential numbering without gaps/collisions:** Lock `workspace_settings` row `FOR UPDATE`, read & increment `nextInvoiceSeq`, format `INV-${String(seq).padStart(4, '0')}` (honoring `invoice_org_number_uidx`).
- **Immutability:** Never hard-delete `invoice`, `invoice_item`, `payment`, `ledger_entry`, or `audit_log`. Voiding sets `status = 'void'`, `voidedAt`, releases `billedInvoiceId = NULL` on linked deliverables, and appends reversing `ledger_entry` rows.
- **Balanced double-entry ledger:** Every journal posting calls `assertBalancedJournal` inside `db.transaction` before inserting.
- **Webhook replay & amount verification:** Raw-body HMAC verification, unique `idempotencyKey` constraint, strict currency + exact `totalMinor` check before transitioning invoice to `paid`.
- **CSV injection safety:** Every string cell passes through `escapeCsvCell` so Excel/Sheets cannot evaluate formulas.
- **Non-PII `audit_log`:** Record `{ invoiceNumber, totalMinor, currency }` / `{ provider, amountMinor, currency }` without customer emails, Stripe tokens, or bank references.
- **Env gating:** Keep `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` optional in local dev/CI so `pnpm verify` stays 100% offline.

## 6. Micro-Task Execution Plan (Strictly ≤ 2–4 Files / 1 Layer per Turn)

| Task | Scope | Files | Verify Command |
| :--- | :--- | :--- | :--- |
| **4.1** | Core `PaymentPort`, `ApiErrorCode` additions, `@hex/core/invoices` math/ledger/CSV helpers + tests | `packages/core/src/ports.ts`, `schemas.ts`, `invoices.ts`, `package.json`, `index.ts`, `__tests__/invoices.test.ts` | `pnpm --filter @hex/core test` |
| **4.2** | `StripePaymentAdapter` + `MockPaymentAdapter` in `@hex/adapters` + tests | `packages/adapters/package.json`, `src/payments.ts`, `src/index.ts`, `__tests__/payments.test.ts` | `pnpm --filter @hex/adapters test` |
| **4.3** | DB schema hardening + `0004_*.sql` migration | `packages/db/src/schema/crm.ts`, `billing.ts`, `drizzle/0004_*.sql` | `pnpm db:generate && pnpm --filter @hex/db typecheck` |
| **4.4a** | `DrizzleInvoiceRepository` (create draft, issue, markPaid, void, list, detail, CSV query) + tests | `packages/db/src/repositories/invoice-repository.ts`, `invoice-types.ts`, `index.ts`, `__tests__/invoice-math.test.ts` | `pnpm --filter @hex/db test && pnpm --filter @hex/db typecheck` |
| **4.4b** | Extend `portal-repository.ts` (hide draft invoices, checkout eligibility, idempotent webhook settle) | `packages/db/src/repositories/portal-repository.ts`, `project-types.ts` | `pnpm --filter @hex/db test && pnpm --filter @hex/db typecheck` |
| **4.5a** | Hono authenticated invoice API + CSV export + tests | `apps/web/src/server/routes/invoices.ts`, `app.ts`, `__tests__/invoices-api.test.ts` | `pnpm --filter @hex/web test` |
| **4.5b** | Hono public portal checkout route + Stripe webhook route + tests | `apps/web/src/server/routes/public-portal.ts`, `webhooks.ts`, `app.ts`, `__tests__/webhooks-api.test.ts` | `pnpm --filter @hex/web test` |
| **4.6** | Agency UI: **Generate invoice** on `/dashboard/projects/[id]` + `/dashboard/invoices` & `[id]` (Print-to-PDF + CSV) | `apps/web/src/components/dashboard-nav.tsx`, `app/dashboard/invoices/**`, `components/invoices-*.tsx` | `pnpm --filter @hex/web typecheck && pnpm --filter @hex/web build` |
| **4.7** | Public portal UI: **Invoices** section + **Pay with Stripe** on `/p/[token]` | `apps/web/src/app/p/[token]/page.tsx`, `components/public-portal-view.tsx` | `pnpm --filter @hex/web typecheck && pnpm --filter @hex/web build` |
| **4.8** | Final Gate: `security-audit`, `finops-review`, `0004` migration, `pnpm verify`, live E2E smoke check | Spec status → `Implemented` | `pnpm verify` |

## 7. Acceptance Criteria & Tests

- [x] `@hex/core` unit tests for `buildInvoiceTotals` (incl. credit lines & negative floor), `buildIssuedJournalEntries`, `buildVoidReversalEntries`, `buildPaymentJournalEntries`, `assertBalancedJournal`, and `escapeCsvCell`
- [x] `@hex/adapters` unit tests for `MockPaymentAdapter` and `StripePaymentAdapter` webhook signature verification
- [x] `0004_*.sql` inspected line-by-line (all new columns, indexes, partial unique index, and `CHECK` constraints present; zero dropped data)
- [x] `@hex/web` Hono tests for double-billing (`409 ALREADY_BILLED`), negative total (`409 INVOICE_TOTAL_NEGATIVE`), `$0` auto-paid fast-path, RBAC (`owner`/`admin` issue/mark-paid/void/export), void releasing `billedInvoiceId` + reversing ledger rows, draft invisibility on `/p/[token]`, Stripe webhook raw-body signature + replay idempotency + amount mismatch rejection, and CSV formula escaping
- [x] `security-audit` & `finops-review` checklists completed on final diff
- [x] `pnpm verify` exits `0` + live E2E browser smoke check across `/dashboard/projects/[id]`, `/dashboard/invoices`, and `/p/[token]`

## 8. Confirmed Decisions

1. **Stripe MVP mode:** Single workspace `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` (test mode locally) for Slice 4; Stripe Connect multi-tenant payouts are deferred until post-MVP.
2. **Voiding unpaid invoices:** Voiding a `sent`/`overdue` invoice clears `billedInvoiceId` on linked milestones/change orders so they can be re-billed, while keeping the voided invoice and reversing `ledger_entry` rows immutable.
3. **RBAC:** Any workspace member can create `draft` invoices; `owner`/`admin` only can `issue`, `mark-paid`, `void`, and `export.csv`.
