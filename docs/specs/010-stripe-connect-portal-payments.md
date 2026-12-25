# Spec 010: Stripe Connect Express — Direct Client Portal Payments

- **Status:** Implemented
- **Phase:** Phase 3
- **Date:** 2026-12-25

## 1. Goal & User Flow

Agencies currently share invoices via `/p/[token]` with a **Pay with Stripe** button that routes into the platform's own Stripe Checkout account. To let agencies collect invoice payments directly into their own bank account (and avoid platform funds commingling or showing dead payment buttons when unconfigured), Hex will support **Stripe Connect Express** destination charges per workspace.

Happy path:
1. Studio `owner` opens **Settings → Billing** (or **Settings → Payouts** tab) and clicks **Connect Stripe account**.
2. Hex creates a Stripe Express connected account (persisted on `workspace_settings`), generates a one-time onboarding Account Link, and redirects the owner to Stripe.
3. On return (or via `account.updated` Connect webhook), Hex refreshes `stripe_connect_status`, `charges_enabled`, and `payouts_enabled`.
4. When a client opens `/p/[token]`, **Pay with Stripe** is shown only when the platform Stripe adapter is configured **and** the workspace has `charges_enabled = true`.
5. Starting checkout creates a Stripe Checkout Session using `payment_intent_data.transfer_data.destination = stripe_connect_account_id` (optional integer `application_fee_amount` calculated via `@hex/core/money`, defaulting to `0`).
6. The existing `/api/webhooks/stripe` handler verifies the Connect/platform webhook signature, checks the connected account ID matches the workspace's stored account, and settles the invoice atomically using the existing ledger + `idempotency_key` path.

## 2. Scope

- **In scope:**
  - `workspace_settings` Connect columns (`stripe_connect_account_id`, `stripe_connect_status`, `stripe_connect_charges_enabled`, `stripe_connect_payouts_enabled`, `stripe_connect_updated_at`).
  - `PaymentPort` extensions in `@hex/core/ports` for Express account creation, Account Link generation, account status fetch, and optional `destinationAccountId` + `applicationFeeMinor` on Checkout Session creation.
  - `StripePaymentAdapter` implementation in `@hex/adapters` (zero Stripe SDK imports in `apps/*` or `packages/core`).
  - API routes under `/api/v1/billing/connect/*` (`owner` only) and `account.updated` handling in `/api/webhooks/billing` or dedicated `/api/webhooks/stripe-connect`.
  - Settings UI card showing connection status (`Not connected`, `Onboarding incomplete`, `Active — payouts enabled`, `Restricted`) with **Connect Stripe** / **Continue setup** / **Open Stripe Express dashboard** login link.
  - Public portal visibility guard: hide **Pay with Stripe** on `/p/[token]` unless online payments are actually enabled for that workspace (showing bank transfer instructions or a quiet notice otherwise).
- **Out of scope:**
  - Automated multi-currency FX conversion (invoice currency must match the connected account's supported settlement currency or fail gracefully with a clear message).
  - Dispute/chargeback workflow UI and partial payments / ACH Direct Debit (separate future spec).
  - Retroactive payouts for invoices already marked paid offline.

## 3. Data Model Changes

Add nullable/defaulted columns on `workspace_settings` (`packages/db/src/schema/workspace.ts`):
- `stripe_connect_account_id text` — partial unique index (`WHERE stripe_connect_account_id IS NOT NULL`)
- `stripe_connect_status text not null default 'not_connected'` — CHECK `IN ('not_connected', 'pending', 'active', 'restricted')`
- `stripe_connect_charges_enabled boolean not null default false`
- `stripe_connect_payouts_enabled boolean not null default false`
- `stripe_connect_updated_at timestamptz`

All updates scoped by `organizationId` and recorded in `audit_log` (`billing.connect_account_created`, `billing.connect_account_updated`). Reuse `billing_webhook_event` (`UNIQUE(event_id)`) for Connect `account.updated` webhook deduplication.

## 4. API & Contracts

- `POST /api/v1/billing/connect/onboarding` (`owner` only, rate-limited)
  - Lazily creates Express account if `stripe_connect_account_id` is null, persists it inside a transaction (`WHERE stripe_connect_account_id IS NULL`), returns `{ url: string }`.
- `POST /api/v1/billing/connect/login-link` (`owner` only, rate-limited)
  - Returns `{ url: string }` for connected accounts (`not_connected` returns `409`).
- `GET /api/v1/billing/connect/status` (`owner` / `admin` read)
  - Returns `{ configured, accountId, status, chargesEnabled, payoutsEnabled }`.
- `POST /api/public/portal/:token/invoices/:invoiceId/checkout`
  - Returns `503 PAYMENTS_NOT_ENABLED` if the platform adapter is absent or `chargesEnabled === false`.
  - Passes `destinationAccountId` and integer `applicationFeeMinor` (via `@hex/core/money`, validated `0 <= fee < invoice.totalMinor`) to `PaymentPort.createCheckoutSession`.
- `POST /api/webhooks/stripe-connect`
  - Verifies signature using `STRIPE_CONNECT_WEBHOOK_SECRET`, handles `account.updated` (deduped via `billing_webhook_event`), rejects mismatched `organizationId` / `accountId`.

## 5. Edge Cases & Security

- **Cross-tenant isolation:** Never accept `accountId` from request bodies; always resolve from `tenant.organizationId` (authenticated) or opaque `portalToken` (public).
- **RBAC:** Only workspace `owner` can initiate onboarding or open the Express dashboard link (`403` for `admin`/`member`).
- **Stale / replayed `account.updated` events:** Guard with `stripe_connect_updated_at` timestamp comparison + `billing_webhook_event` `UNIQUE(event_id)`.
- **Redirect safety:** Build `return_url` / `refresh_url` strictly from `getAppBaseUrl()` (never from `Host` or request body); validate Stripe redirect URLs are `https://`.
- **Financial math:** Compute `applicationFeeMinor` exclusively with integer math via `@hex/core/money` (floor/round bps) and reject any fee >= `amountMinor`.
- **Degraded mode:** When `STRIPE_SECRET_KEY` is unset, Settings UI shows "Platform Stripe not configured" and `/p/[token]` hides **Pay with Stripe** instead of surfacing a broken button.
- **Immutability:** Never delete `payment`, `ledger_entry`, or `audit_log` rows; existing void/reconciliation behavior stays unchanged.

## 6. Micro-Task Plan

1. **Task 10.1 (`@hex/core`):** Pure Connect status helper (`deriveConnectStatus`), `applicationFeeMinor` helper, and `PaymentPort` interface extensions + unit tests.
2. **Task 10.2 (`@hex/db`):** Additive `workspace_settings` migration + `DrizzleBillingRepository` Connect methods + unit tests.
3. **Task 10.3 (`@hex/adapters`):** Extend `StripePaymentAdapter` with Express account / onboarding link / login link / destination-charge checkout + mocked HTTP tests.
4. **Task 10.4 (`apps/web` API):** `/v1/billing/connect/*` routes, `/webhooks/stripe-connect`, portal `onlinePaymentsEnabled` flag, and portal checkout guard + API tests.
5. **Task 10.5 (`apps/web` UI):** Connect payouts card in Settings → Billing and hide **Pay with Stripe** on `/p/[token]` when disabled.

## 7. Acceptance Criteria & Tests

- [ ] Unit tests in `@hex/core` covering Connect status transitions and integer fee calculations
- [ ] Offline migration generated & inspected (`db-migration` checklist) + repository tests
- [ ] Adapter tests verifying exact Stripe form params (`transfer_data[destination]`, `application_fee_amount`) and webhook signature verification
- [ ] API tests verifying `owner`-only RBAC, `503` when disabled, and `account.updated` dedup/mismatch rejection
- [ ] UI check on Settings → Billing and `/p/[token]` (both enabled and unconfigured states)
- [ ] `pnpm verify` exits `0`
