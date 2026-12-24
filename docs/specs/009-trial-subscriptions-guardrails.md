# Spec 009: 14-Day Trial, Anti-Abuse Guardrails & Studio Subscriptions

- **Status:** Approved
- **Phase:** Stage 2 (Slice 9 — Beta → Paid Production Readiness)
- **Date:** 2026-12-24

## 1. Goal & User Flow

A permanent free 1-project "Starter" plan doesn't fit a niche B2B agency platform. Instead, every new workspace gets a **14-day no-card free trial** of Studio (`$49/mo` USD), protected by lightweight anti-abuse guardrails so bots and throwaway accounts cannot burn Resend reputation or spam the DB.

1. New user signs up and creates **1 trial workspace** (`subscription_status = 'trialing'`, `trial_ends_at = now + 14 days`).
2. User can immediately explore the workspace, *but* must verify their email before sending any outbound email (team invites or client notifications) or creating a 2nd workspace.
3. During the trial, soft ceilings protect against abuse without hurting genuine evaluation:
   - Max **5 active projects**
   - Max **5 pending team invitations**
   - Max **20 outbound emails/day/org** (max **100/trial**), **3/hr per recipient**
4. After Day 14 without a subscription, the workspace enters **read-only mode** (exports and already-issued client invoice payments still work; new mutations return `402 TRIAL_EXPIRED`).
5. Owner/admin opens `/dashboard/settings/billing`, clicks **Upgrade to Studio ($49/mo)** → Stripe Checkout. Verified webhooks activate `studio` (`active`) and unlock full quotas + multi-org support.

## 2. Scope

- **In scope:**
  - Pure `@hex/core/billing` module (`PLAN_TIER`, `SUBSCRIPTION_STATUS`, `TRIAL_DAYS = 14`, `STUDIO_MONTHLY_PRICE_MINOR = 4900`, `TRIAL_LIMITS`, `STUDIO_LIMITS`, `canWriteWorkspace`, `canCreateProject`, `isStudioActive`).
  - Drizzle migration adding `plan`, `subscription_status`, `trial_ends_at`, `stripe_customer_id`, `stripe_subscription_id`, `subscription_current_period_end`, `subscription_updated_at` to `workspace_settings`.
  - Tier 1 anti-abuse guardrails:
    - Better Auth email verification hook (`emailVerification`) + gate on outbound emails (`team.ts`, `milestones.ts`, `change-orders.ts`, `invoices.ts`).
    - One trial org per user (`beforeCreateOrganization` in `auth.ts`).
    - Shared outbound email quota helper via `RateLimitPort` (`email:org:<orgId>:day`, `email:to:<hash>:<orgId>`).
    - `10/hr/org` limit on billing checkout/portal.
  - `BillingPort` in `@hex/core/ports` + `StripeBillingAdapter` in `@hex/adapters`.
  - `/api/v1/billing` (`GET`, `POST /checkout`, `POST /portal`), `POST /api/webhooks/stripe-billing`, and `402 TRIAL_EXPIRED` / `402 TRIAL_LIMIT_REACHED` enforcement.
  - UI: `/dashboard/settings/billing` + trial countdown/read-only banner.
- **Out of scope:** annual billing, seat-based pricing, coupons, Turnstile/CAPTCHA (Tier 2), disposable-email blocklist (Tier 2), clickable `/demo` sandbox (Tier 2), per-agency Stripe Connect Express (Slice 10).

## 3. Data Model Changes

Add columns to `workspace_settings` (scoped by existing unique `organization_id`):

- `plan text NOT NULL DEFAULT 'trial'` — `CHECK (plan IN ('trial', 'studio'))`
- `subscription_status text NOT NULL DEFAULT 'trialing'` — `CHECK (subscription_status IN ('none', 'trialing', 'active', 'past_due', 'canceled'))`
- `trial_ends_at timestamp` (set to `now() + 14 days` on org creation)
- `stripe_customer_id text` (unique partial index where not null)
- `stripe_subscription_id text` (unique partial index where not null)
- `subscription_current_period_end timestamp`
- `subscription_updated_at timestamp` (guards against out-of-order webhooks)

No changes to `invoice`, `invoice_item`, `payment`, `ledger_entry`, or `audit_log`.

## 4. API & Contracts

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/v1/billing` | any member | `{ plan, subscriptionStatus, trialEndsAt, currentPeriodEnd, activeProjectCount, limits, billingEnabled }` |
| POST | `/v1/billing/checkout` | owner/admin | rate-limited `10/hr/org`; returns `{ checkoutUrl }` |
| POST | `/v1/billing/portal` | owner/admin | rate-limited `10/hr/org`; returns `{ portalUrl }` |
| POST | `/webhooks/stripe-billing` | Stripe sig | raw body verified via `stripe-signature`; updates plan + `audit_log` |

Mutating `/v1/*` routes enforce `canWriteWorkspace()` (`402 TRIAL_EXPIRED` when trial expired and not paid). Public portal invoice payment and read/CSV routes remain open.

## 5. Edge Cases & Security

- **Email reputation / phishing:** no outbound invite or client notification email may be sent while `user.emailVerified === false` (`403 EMAIL_NOT_VERIFIED`).
- **Trial hopping:** `beforeCreateOrganization` rejects creating a 2nd org unless the user already owns an `active` paid `studio` workspace.
- **Webhook trust & ordering:** verify raw body with `STRIPE_BILLING_WEBHOOK_SECRET`; reject events older than `subscription_updated_at`.
- **Cross-tenant:** all `/v1/billing/*` queries scope by `tenant.organizationId`.
- **Production proxy IP:** pin `TRUSTED_PROXY_HOPS` in production so `extractClientIp` cannot be spoofed.
- **Fail-closed when unconfigured:** if `STRIPE_SECRET_KEY` / `STRIPE_STUDIO_PRICE_ID` are unset, `billingEnabled: false` and checkout/portal return `503 BILLING_UNAVAILABLE`.
- **Money math:** `$49/mo` stored as `4900` integer minor units (`USD`).
- **Audit:** record `billing.subscription_updated` in `audit_log` with `{ plan, status }` (no PII).

## 6. Micro-Task Plan (one per turn, hard stop after each)

- [x] 9.0 This spec, with Tech Lead sign-off
- [x] 9.1 `@hex/core/billing` pure rules + `BillingPort` in `@hex/core/ports` + tests
- [x] 9.2 Drizzle schema update + migration for `workspace_settings` trial/billing columns (`db-migration` skill)
- [x] 9.3 Email verification hook + outbound email quota helper (`RateLimitPort`) + 1-trial-org cap in `auth.ts` + tests
- [x] 9.4 `StripeBillingAdapter` in `@hex/adapters` + tests
- [x] 9.5a Billing repository (`DrizzleBillingRepository`) + billing `ApiErrorCode`s + tests
- [x] 9.5b `/v1/billing`, `/webhooks/stripe-billing`, and trial/quota enforcement + tests
- [x] 9.6 UI: `/dashboard/settings/billing` + trial status/expired banner & email-verify banner
- [x] 9.7 `security-audit` pass, `pnpm verify`, docs & roadmap update

## 7. Acceptance Criteria & Tests

- [x] Unit tests in `@hex/core` cover `canWriteWorkspace`, `canCreateProject`, and trial vs studio limits
- [x] Tests cover unverified-email outbound block, 2nd-trial-org block, and email quota rate limits
- [x] Adapter tests cover Stripe checkout, portal, and webhook signature verification
- [x] API tests cover `403 FORBIDDEN_ROLE` for members, `402 TRIAL_EXPIRED`, `402 TRIAL_LIMIT_REACHED`, and out-of-order webhook guard
- [x] `pnpm verify` passes
