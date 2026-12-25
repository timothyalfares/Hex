# Spec 014: Optional Deliverable & Preview Links (`PF-009` Part 2)

- **Status:** Implemented
- **Phase:** Phase 2 (Day-1 Sign-Off Loop)
- **Date:** 2026-12-25

## 1. Goal & User Flow

When an agency asks a client to sign off a milestone or approve a change order on `/p/[token]`, they currently only have plain text `title` and `description`. Adding an **optional `deliverableUrl`** (and optional short label) gives clients one-click access to the Figma file, Loom walkthrough, staging preview, or Google Doc — right next to **Sign off** / **Approve**.

- **Strictly optional:** items without a link render cleanly with zero empty placeholders.
- **No binary uploads, no SSRF unfurling, no new API routes.** *(Preview screenshot uploads are parked in `product-feedback.md` as `PF-013` for a later priority call.)*

### Happy Path

1. Agency member creates or edits a **Milestone** or **Change Order** and optionally pastes an `https://` link + optional label (e.g., `"Figma Prototype"`).
2. Client opens `/p/[token]` and sees a clean button labeled with `deliverableLabel` (or auto-inferred from the hostname: Figma, Loom, Linear, Notion, GitHub, Google Docs/Drive, Vercel, or `"View deliverable"`).
3. Once a milestone is `signed_off` or a change order is `approved` / `declined`, the link locks with the item as read-only record of what was approved.

## 2. Scope

- **In scope:**
  - Tiny pure helper (`deliverableUrl` + `deliverableLabel` Zod schemas, `isSafeDeliverableUrl`, `inferDeliverableLinkLabel`).
  - 2 additive nullable columns + `CHECK` constraints on `milestone` and `change_order`.
  - Pass both fields through existing milestone, change-order, project, and portal repos/DTOs (clearing `deliverableUrl` clears `deliverableLabel`).
  - Optional inputs + link pill on agency project page (`/dashboard/projects/[id]`).
  - Safe **View deliverable** button on client portal (`/p/[token]`).
- **Out of scope:**
  - Image/file uploads (`PF-013`, backlog — revisit by priority).
  - Multiple links per item, link unfurling/scraping, or analytics.
  - Embedding raw private deliverable URLs inside email bodies (portal remains the primary CTA).

## 3. Data Model Changes

Additive nullable columns on `milestone` and `change_order` in [`packages/db/src/schema/crm.ts`](../../packages/db/src/schema/crm.ts):

- `deliverable_url text` (nullable) — `CHECK`: `NULL OR (deliverable_url ~ '^https://' AND length(deliverable_url) <= 2048)`
- `deliverable_label text` (nullable) — `CHECK`: `NULL OR (deliverable_url IS NOT NULL AND length(btrim(deliverable_label)) BETWEEN 1 AND 60)`

Zero destructive changes; existing rows default to `NULL`. All queries remain scoped by `organizationId`.

## 4. API & Contracts

**No new API endpoints.** Extend existing Zod schemas & DTOs:
- `CreateMilestoneSchema`, `UpdateMilestoneSchema` (`@hex/core/projects`): optional nullable `deliverableUrl`, `deliverableLabel`.
- `CreateChangeOrderSchema`, `UpdateChangeOrderSchema` (`@hex/core/change-orders`): optional nullable `deliverableUrl`, `deliverableLabel`.
- `PublicPortalMilestoneDTO`, `PublicPortalChangeOrderDTO`: add `deliverableUrl: string | null`, `deliverableLabel: string | null`.
- Clearing `deliverableUrl` (`null`) automatically clears `deliverableLabel` (`null`) inside the repository update patch.

## 5. Edge Cases & Security

- **URL safety:** Strictly `https://` only, reject `http://` / `javascript:` / `data:` / `vbscript:` / embedded credentials (`user:pass@`) / control chars / `> 2048` chars in Zod, Postgres `CHECK`, and client render (`isSafeDeliverableUrl`).
- **External link hygiene:** Render with `target="_blank" rel="noopener noreferrer nofollow"`. Portal already emits `Referrer-Policy: no-referrer` so `portalToken` never leaks.
- **No SSRF:** Server never fetches or previews the URL.
- **Immutability & audit:** Respects existing lock rules (`MILESTONE_LOCKED`, `CHANGE_ORDER_LOCKED`, `PROJECT_COMPLETED`/`PROJECT_ARCHIVED`); `audit_log` records `changedFields` only (never raw URLs).

## 6. Micro-Task Plan (After Approval)

1. **Task 14.1 (`@hex/core`):** Add deliverable URL/label schemas + `isSafeDeliverableUrl` + `inferDeliverableLinkLabel` + wire into `projects.ts` & `change-orders.ts` + Vitest tests.
2. **Task 14.2 (`@hex/db`):** Add 2 nullable columns + `CHECK` constraints to `milestone` & `change_order`, run `pnpm db:generate`, inspect SQL, and wire repositories + portal DTOs + unit tests.
3. **Task 14.3 (`apps/web` UI):** Add optional link inputs & pill on `/dashboard/projects/[id]` (`project-detail.tsx`, `project-change-orders.tsx`).
4. **Task 14.4 (`apps/web` Portal UI + Verify):** Render safe **View deliverable** button on `/p/[token]`, run `security-audit`, update docs, and pass `pnpm verify`.

## 7. Acceptance Criteria & Tests

- [x] Unit tests in `@hex/core` covering `https://` acceptance, unsafe/credentialed/overlong URL rejection, empty-to-`null` trimming, and host label inference
- [x] Drizzle migration generated & inspected (`db-migration` checklist)
- [x] Repository tests verifying URL/label clear coupling and portal DTO allowlist
- [ ] UI smoke check on `/dashboard/projects/[id]` and `/p/[token]` (manual click-through with running server)
- [x] `security-audit` pass + `pnpm verify` exits `0`
