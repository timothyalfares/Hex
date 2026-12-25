# Spec 018: Email `replyTo` & Approval Attestation (`PF-019` + `PF-020`)

- **Status:** Implemented
- **Phase:** Phase 2 (Launch Blockers)
- **Date:** 2026-12-26

## 1. Goal & User Flow

Close the two tiny, verified launch blockers caught in Session 6 of [product-feedback.md](../product-feedback.md) with **zero DB migration**:

1. **`PF-019` — Fix the `noreply@` reply black hole:** Both `SmtpEmailAdapter` and `ResendEmailAdapter` already forward `replyTo`, yet none of Hex's 4 agency-triggered client email routes pass it. When a client replies to an invoice, change order, milestone review, or reminder email, it vanishes into `noreply@`.
2. **`PF-020` — Explicit approval attestation on `/p/[token]`:** Replace bare typed-name sign-off with a mandatory authorization checkbox (server-enforced via Zod + recorded in `audit_log` + printed on Signed Approval / Change-Order PDF receipts) so accidental clicks and Stripe Connect disputes have clear affirmative consent.

**Happy path:**
1. Agency triggers a milestone review, change order, invoice sent/paid, or reminder email → `replyTo` is set to the authenticated sender's verified email (`tenant.userEmail`) so client replies land directly in their inbox.
2. Client opens `/p/[token]` and clicks **Approve & Sign Off** or **Approve Change Order**.
3. Modal requires:
   - Full name (`>= 2` chars, single line, existing `SignerNameSchema`)
   - **Mandatory checkbox:** *"I am authorized to approve this [deliverable / scope & price change] and understand this approval unlocks billing."*
4. Server rejects missing/false `authorized` (`400 VALIDATION_ERROR`), completes the transition atomically, and records `{ attested: true, attestationVersion: 'v1' }` inside the existing `audit_log` entry metadata.
5. Printable **Signed Approval / Change-Order PDF Receipt** displays the attestation statement alongside the signer name and UTC timestamp.

## 2. Scope

- **In scope:**
  - **`PF-019`:** Pass `replyTo: tenant.userEmail` (only if valid, single-line, no control chars) in:
    - `apps/web/src/server/routes/milestones.ts` (`ready_for_review` email)
    - `apps/web/src/server/routes/change-orders.ts` (`sent` email)
    - `apps/web/src/server/routes/invoices.ts` (`sent` & manual `paid` emails)
    - `apps/web/src/server/routes/reminders.ts` (milestone, change order, & invoice reminders)
  - **`PF-020`:**
    - Add `authorized: z.literal(true, { errorMap: () => ({ message: 'Please confirm you are authorized to approve.' }) })` to `PublicSignOffSchema` (`@hex/core/projects`) and `PublicApproveChangeOrderSchema` (`@hex/core/change-orders`).
    - Record `attested: true, attestationVersion: 'v1'` in `audit_log` metadata inside `DrizzlePortalRepository.signOffMilestone` and `approveChangeOrder`.
    - Add mandatory checkbox + helper copy in `public-portal-view.tsx` (both Sign Off and Approve Change Order modals, including `/demo` compatibility!).
    - Display concise attestation statement on `approval-receipt-view.tsx` when `status === 'signed_off' | 'approved'`.
- **Out of scope:**
  - Database schema changes or migrations (uses existing `audit_log.metadata` JSONB).
  - Full 2FA / TOTP / client accounts or forced email OTP on every approval *(optional per-project email OTP gate for high-value approvals is noted as a future follow-up if enterprise agencies request it)*.
  - Storing raw client IP addresses in `audit_log` (avoids new GDPR/Privacy Policy changes in this slice).
  - Custom per-workspace SMTP/sending domains (`from: billing@agency.com` — Phase 3/4).
  - Client-facing confirmation email on sign-off (can be added as a fast follow-up once `PF-019` lands, reusing `replyTo`).

## 3. Data Model Changes

**None (zero DB migration).** `audit_log.metadata` (JSONB) gains two non-PII fields on `milestone.signed_off` and `change_order.approved`:
```json
{ "attested": true, "attestationVersion": "v1" }
```

## 4. API & Contracts

- **`POST /api/public/portal/:token/milestones/:milestoneId/sign-off`** (`PublicSignOffSchema`, `.strict()`):
  ```ts
  { signerName: string, authorized: true }
  ```
- **`POST /api/public/portal/:token/change-orders/:changeOrderId/approve`** (`PublicApproveChangeOrderSchema`, `.strict()`):
  ```ts
  { signerName: string, authorized: true }
  ```
- Missing or `false` `authorized` returns `400 VALIDATION_ERROR`.
- Outbound email routes (`milestones.ts`, `change-orders.ts`, `invoices.ts`, `reminders.ts`): no request/response change; `EmailPort.sendEmail` payload now includes `replyTo: tenant.userEmail`.

## 5. Edge Cases & Security

- **Email header injection:** `replyTo` is strictly derived from the authenticated Better Auth session (`tenant.userEmail` — verified via `requireVerifiedEmailResponse`, never client-supplied body input). Adapters already pass structured fields (not raw headers).
- **Backward compatibility in `/demo`:** `public-portal-view.tsx` requires the checkbox consistently in both live `/p/[token]` and `/demo`, giving prospects an authentic preview of the approval experience.
- **No accidental bypass:** Server enforces `authorized: z.literal(true)` independently of the disabled UI button.
- **No PII expansion:** `audit_log` continues to omit raw IPs, emails, and user agents; existing `SignerNameSchema` control-character protections remain intact.
- **Privacy / leak defense (context):** Hex relies on 256-bit unguessable tokens, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, CSRF origin checks, rate limiting, and 1-click **Rotate link**. Optional 6-digit email OTP verification for high-value approvals is intentionally deferred as a configurable enterprise toggle rather than forced friction on every approval.

## 6. Micro-Task Plan (After Approval)

1. **Task 18.1 (`@hex/core` + `@hex/db`):** Add `authorized: z.literal(true)` to `PublicSignOffSchema` & `PublicApproveChangeOrderSchema`, record `attested: true, attestationVersion: 'v1'` in `DrizzlePortalRepository`, update/add unit tests.
2. **Task 18.2 (`apps/web` API):** Pass `replyTo: tenant.userEmail` across all 4 client email routes (`milestones.ts`, `change-orders.ts`, `invoices.ts`, `reminders.ts`) + update API tests (`public-portal`, `milestones`, `change-orders`, `invoices`, `reminders`).
3. **Task 18.3 (`apps/web` UI + Verify):** Add mandatory attestation checkbox to `public-portal-view.tsx` and attestation note to `approval-receipt-view.tsx`, update `docs/product-feedback.md` (`PF-019`, `PF-020` → Done), run `pnpm verify` (`typecheck && lint && test && build`), and verify exit code `0`.

## 7. Acceptance Criteria & Tests

- [x] Unit tests in `@hex/core` reject missing / `false` `authorized` on both schemas
- [x] API tests verify `400 VALIDATION_ERROR` when `authorized` is omitted or `false`
- [x] API tests verify `replyTo: tenant.userEmail` is passed on milestone review, CO sent, invoice sent/paid, and reminder emails
- [x] UI renders mandatory unchecked checkbox on both sign-off and CO approval modals (disabling submit until checked) and displays attestation statement on approval receipts
- [x] `pnpm verify` exits `0`
