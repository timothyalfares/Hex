---
name: security-audit
description: >-
  Use when reviewing code, PRs, API routes, Better Auth/RBAC middleware,
  public portals (/p/[token], booking pages), file uploads, webhooks, or
  dependencies for security vulnerabilities and multi-tenant isolation bugs.
---

# Security Audit Runbook

Audit the target diff or feature area through an adversarial AppSec lens tailored to Hex's multi-tenant SaaS attack surfaces.

## Audit Checklist

1. **Multi-Tenant Isolation & IDOR**
   - Every business query/mutation explicitly scopes by the authenticated session's `organizationId` (never trusting client-supplied `organizationId` in request bodies, query params, or headers).
   - Privileged actions verify workspace role (`owner`, `admin`, `member`).
   - Single-record lookups (`GET/PATCH/DELETE /:id`) include `organizationId` in the `WHERE` clause so guessing another tenant's UUID returns `404`/`403`.

2. **Public Endpoints & Token Security**
   - On `/p/[token]` and `/[orgSlug]/book/[eventSlug]`, resolve the tenant solely from the verified opaque token or slug before querying any related record.
   - Verify portal tokens are high-entropy cryptographically random strings (never sequential IDs or predictable hashes).
   - Confirm public responses omit internal IDs, notes, or fields not intended for clients.

3. **Input Validation & Injection**
   - Every Hono route validates `param`, `query`, and `json` inputs with Zod.
   - No raw SQL string interpolation in Drizzle (`sql.raw` with untrusted input).
   - No `dangerouslySetInnerHTML`, unvalidated `href`/redirect targets, or unsanitized HTML email interpolation.

4. **File Storage & Path Safety**
   - All file operations go through `StoragePort` (`@hex/adapters`), never direct `node:fs` or S3 SDK calls from `apps/*`.
   - Object keys are tenant-prefixed (`<orgId>/...`) and reject path traversal (`..`, null bytes, absolute paths).
   - Uploads enforce size limits and content-type allowlists.

5. **Webhooks & External Trust Boundaries**
   - Verify cryptographic signatures (e.g., Stripe `constructEvent` on the raw request body) before parsing or acting on webhook payloads.
   - Enforce replay/idempotency protection so duplicate deliveries are safe no-ops.

6. **Secrets, PII & Error Leakage**
   - No hardcoded secrets or credentials; no private env vars prefixed with `NEXT_PUBLIC_`.
   - API error responses return safe messages without stack traces or raw SQL/database errors.
   - Passwords, session tokens, portal tokens, and payment details are never written to logs.

7. **Dependencies & Config**
   - When network access is available, run `pnpm audit` and review critical/high advisories.
   - Confirm Biome `security` rules remain enabled in `biome.json`.

## Output Format

Report findings ranked by severity (`Critical`, `High`, `Medium`, `Low`). For each finding include:
- Exact file and line range
- Concrete exploit or failure scenario
- Recommended fix

If no issues are found in a category, explicitly list what was checked and verified clean.
