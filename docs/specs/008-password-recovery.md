# Spec 008: Password Recovery

- **Status:** Implemented (E2E verified)
- **Phase:** Stage 2 (Slice 8 — Beta → Paid Production Readiness)
- **Date:** 2026-12-24

## 1. Goal & User Flow

Users cannot recover a forgotten password today. This small slice adds self-serve password reset using Better Auth's built-in flow and Hex's existing `EmailPort` (**no DB migration**).

1. User clicks **Forgot password?** on `/login` → lands on `/forgot-password`.
2. User enters their email and submits. Hex always shows a generic confirmation message (no email enumeration).
3. If the account exists, Better Auth calls `sendResetPassword` and Hex sends a reset link via `EmailPort` to `/reset-password?token=...`.
4. User sets a new password on `/reset-password`, sees confirmation, and is redirected to `/login`.

## 2. Scope

- **In scope:**
  - `buildPasswordResetEmail` in `@hex/core/emails` (HTML-escaped, sanitized subject, safe `https?://` href).
  - `sendResetPassword` hook in `buildAuth()` (`apps/web/src/server/auth.ts`), best-effort with non-PII logging.
  - UI: `/forgot-password`, `/reset-password`, and a **Forgot password?** link on `/login`.
  - Unit tests for the email template and hook.
- **Out of scope:** email verification (Slice 9), 14-day trial & Stripe subscriptions (Slice 9), Turnstile/CAPTCHA, SMS/MFA recovery, admin-initiated resets.

## 3. Data Model Changes

None. Uses Better Auth's existing `verification` table.

## 4. API & Contracts

Uses Better Auth's built-in endpoints (already covered by `/api/auth/*` rate limiting):
- `POST /api/auth/request-password-reset` — triggers `sendResetPassword`.
- `POST /api/auth/reset-password` — verifies single-use expiring token and updates password.

## 5. Edge Cases & Security

- **Email enumeration:** `/forgot-password` shows the same message whether or not the email has an account.
- **Token safety:** reset tokens are generated, stored with 1-hour expiry, and invalidated after use by Better Auth; `revokeSessionsOnPasswordReset: true` revokes existing sessions inside the same transaction as the password update.
- **Redirect safety:** the reset link is built server-side from `BETTER_AUTH_URL` (`${baseUrl}/reset-password?token=...`), never trusting client-supplied hosts or `redirectTo`.
- **Logging:** `runNotificationBestEffort` logs failures without email addresses or reset tokens.

## 6. Micro-Task Plan (one per turn, hard stop after each)

- [x] 8.0 This spec, with Tech Lead sign-off
- [x] 8.1 `buildPasswordResetEmail` in `@hex/core/emails` + `sendResetPassword` hook in `auth.ts` + tests
- [x] 8.2 UI: `/forgot-password`, `/reset-password`, and **Forgot password?** link on `/login`
- [x] 8.3 `pnpm verify`, docs & roadmap update

## 7. Acceptance Criteria & Tests

- [x] Unit tests in `@hex/core` cover `buildPasswordResetEmail` escaping & safe URL handling
- [x] Unit test in `@hex/web` covers `sendResetPassword` hook (best-effort failure + no PII in logs)
- [x] UI smoke check: request reset → open Mailpit link → set new password → sign in
- [x] `pnpm verify` passes
