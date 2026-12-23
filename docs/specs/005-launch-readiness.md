# Spec 005: Zero-AWS MVP Launch Readiness

- **Status:** Implemented
- **Phase:** Phase 1 (Slice 5 — Launch Readiness)
- **Date:** 2026-12-23

## 1. Goal & User Flow

Take Hex from a feature-complete local MVP (Slices 1–4) to a production-ready **Zero-AWS SaaS launch** (Vercel + Neon Postgres + Resend + Stripe + Upstash Redis). No AWS services, no separate worker container, and no database migrations are required.

### Launch Flows

1. **Public discovery & auth:** Visitor lands on `/` (polished **Hex Studio** marketing page pitching Milestone Sign-Offs, 30-Second Change Orders, and Triggered Billing), reads `/terms` & `/privacy`, signs up or signs in on styled `/signup` & `/login` pages (redirecting straight to `/dashboard/projects`), and sets up their studio on `/onboarding`.
2. **Automated client & agency emails (best-effort):**
   - Agency sends a milestone for review, sends a change order, or issues an invoice → client receives a clean branded email with a link to `/p/[token]`.
   - Client signs off a milestone, approves/declines a change order, or pays an invoice (Stripe webhook / manual) → agency contact receives confirmation, and client receives a payment receipt on paid invoices.
   - Local dev uses `EMAIL_DRIVER=smtp` (Mailpit on `localhost:1025`); production uses `EMAIL_DRIVER=resend` (`RESEND_API_KEY`).
3. **Abuse & rate-limit protection:**
   - Unauthenticated `/api/public/portal/*` and `/api/auth/*` routes enforce sliding/fixed-window rate limits via `RateLimitPort` (`InMemoryRateLimitAdapter` locally, `UpstashRateLimitAdapter` in production), returning `429 RATE_LIMITED` with `Retry-After`.
4. **Operations & deploy:**
   - `.env.example` documents all Zero-AWS MVP env vars, `/api/health` supports optional DB connectivity checks (`?check=db`), and `docs/deploy-mvp.md` gives a concise step-by-step launch runbook (Neon → Vercel → Stripe webhook → Resend DNS → Upstash).

## 2. Scope

- **In scope:**
  - `RateLimitPort` in `@hex/core/ports`, `RATE_LIMITED` in `ApiErrorCode`, and pure HTML-escaped email templates in `@hex/core/emails`
  - `ResendEmailAdapter` (zero-SDK `fetch`), `InMemoryRateLimitAdapter`, and `UpstashRateLimitAdapter` (zero-SDK REST `fetch`) in `@hex/adapters`
  - Email & rate-limit env factories in `apps/web/src/server/`, best-effort email triggers (non-blocking, safe error logging), and rate-limit middleware on `/api/public/portal/*` + `/api/auth/*`
  - **Hex Studio** redesign of `/`, `/login`, `/signup`, `/onboarding` + new `/terms` and `/privacy` legal pages + post-login redirect to `/dashboard/projects`
  - Updated `.env.example`, `/api/health?check=db`, and `docs/deploy-mvp.md`
- **Out of scope:**
  - AWS deployment (RDS, S3, SQS, SES, Secrets Manager — deferred to Phase 3)
  - Separate `apps/worker` background job queue (inline best-effort / `after()` in MVP)
  - Custom agency domains, white-label email sender domains, or password reset UI (can follow right after soft launch if needed)
  - Sentry SDK integration (optional post-launch or confirm in §8)

## 3. Data Model Changes

None — zero schema changes or SQL migrations required in Slice 5.

## 4. Ports, API & Contracts

New `ApiErrorCode` value in `@hex/core/schemas`: `RATE_LIMITED` (`429`).

### `RateLimitPort` (`@hex/core/ports`)

```ts
export interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetAtMs: number
}

export interface RateLimitPort {
  check(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>
}
```

### Pure Email Templates (`@hex/core/emails`)

All user-supplied values (`workspaceName`, `projectTitle`, `itemTitle`, `clientName`, `invoiceNumber`, notes) are strictly HTML-escaped via `escapeHtml()` before interpolation. Each helper returns `{ subject: string; html: string; text: string }`:

- `buildMilestoneReviewEmail`
- `buildChangeOrderSentEmail`
- `buildInvoiceIssuedEmail`
- `buildClientActionNotificationEmail` (sign-off, change order approved/declined)
- `buildPaymentReceiptEmail`

### Rate-Limit Policy

| Route Group | Limit | Window | Key |
| :--- | :--- | :--- | :--- |
| `GET /api/public/portal/:token` | `60` req | `60s` | `portal:get:<ip>` |
| `POST /api/public/portal/:token/*` | `20` req | `60s` | `portal:post:<ip>` |
| `POST /api/auth/*` | `15` req | `60s` | `auth:<ip>` |

On denial: HTTP `429`, `Retry-After: <seconds>`, standard JSON envelope `{ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again shortly.' } }`.

## 5. Edge Cases & Security

- **Best-effort email dispatch:** Email failures (network timeout, invalid API key, Resend 4xx/5xx) MUST NOT roll back or fail milestone, change-order, or invoice database mutations. Log only `{ event, status/code }` — never log recipient emails, `portalToken`, or `RESEND_API_KEY`.
- **HTML/header injection:** Every template value passes through `escapeHtml()`; subjects strip `\r`/`\n` control characters.
- **No-referrer & token hygiene:** Never put `portalToken` in query strings or error logs; emails link cleanly to `${APP_URL}/p/${token}`.
- **Rate-limit IP extraction:** Prefer `x-forwarded-for` first hop (trimmed) or `x-real-ip`; fall back to `'unknown'` so missing headers still share a bounded bucket rather than bypassing limits.
- **Graceful offline fallback:** `EMAIL_DRIVER=console` / `smtp` and `InMemoryRateLimitAdapter` work with zero external keys so `pnpm verify` stays 100% offline.

## 6. Micro-Task Execution Plan (Strictly ≤ 2–4 Files / 1 Layer per Turn)

| Task | Scope | Files | Verify Command |
| :--- | :--- | :--- | :--- |
| **5.1** | Core `RateLimitPort`, `RATE_LIMITED` error code, `@hex/core/emails` HTML-escaped templates + tests | `packages/core/src/ports.ts`, `schemas.ts`, `emails.ts`, `package.json`, `index.ts`, `__tests__/emails.test.ts` | `pnpm --filter @hex/core test` |
| **5.2** | `ResendEmailAdapter`, `InMemoryRateLimitAdapter`, `UpstashRateLimitAdapter` + tests | `packages/adapters/src/email/resend-email.ts`, `rate-limit/*.ts`, `index.ts`, `__tests__/launch-adapters.test.ts` | `pnpm --filter @hex/adapters test` |
| **5.3a** | Server email/rate-limit factories + rate-limit middleware on `/api/public/portal/*` & `/api/auth/*` + tests | `apps/web/src/server/services.ts`, `app.ts`, `app/api/auth/[...all]/route.ts`, `__tests__/rate-limit.test.ts` | `pnpm --filter @hex/web test` |
| **5.3b** | Wire best-effort transactional email hooks on milestone review, change order send/approve/decline, invoice issue & payment | `apps/web/src/server/routes/milestones.ts`, `change-orders.ts`, `invoices.ts`, `public-portal.ts`, `webhooks.ts` | `pnpm --filter @hex/web test` |
| **5.4** | Hex Studio polish for `/`, `/login`, `/signup`, `/onboarding` + `/terms` & `/privacy` + redirect to `/dashboard/projects` | `apps/web/src/app/page.tsx`, `login/page.tsx`, `signup/page.tsx`, `onboarding/page.tsx`, `terms/page.tsx`, `privacy/page.tsx` | `pnpm --filter @hex/web typecheck && pnpm --filter @hex/web build` |
| **5.5** | `.env.example`, `/api/health?check=db`, `docs/deploy-mvp.md` + Final Gate (`security-audit`, `pnpm verify`, live E2E) | `.env.example`, `apps/web/src/server/app.ts`, `docs/deploy-mvp.md`, Spec status → `Implemented` | `pnpm verify` |

## 7. Acceptance Criteria & Tests

- [x] `@hex/core` tests for `escapeHtml`, control-char stripping in subjects, and all 5 email templates (HTML + text)
- [x] `@hex/adapters` tests for `ResendEmailAdapter`, `InMemoryRateLimitAdapter`, and `UpstashRateLimitAdapter`
- [x] `@hex/web` tests for `429 RATE_LIMITED` + `Retry-After` on portal/auth routes and non-blocking email failure handling
- [x] All public/auth/legal pages styled in Hex Studio palette, `next build` exits `0` offline
- [x] `security-audit` checklist passes + `docs/deploy-mvp.md` ready + `pnpm verify` exits `0`

## 8. Confirmed Decisions

1. **Email provider:** Zero-SDK `ResendEmailAdapter` (REST `fetch`) with `EMAIL_DRIVER=resend|smtp|console` for MVP.
2. **Rate limiter:** Zero-SDK `UpstashRateLimitAdapter` (REST `fetch`) in production with automatic `InMemoryRateLimitAdapter` fallback locally.
3. **Sentry SDK:** Deferred until first live deploy to keep Slice 5 zero extra dependencies.
