# Spec 017: Fast SOW-to-Milestone Importer (`PF-004`)

- **Status:** Implemented
- **Phase:** Phase 2
- **Date:** 2026-12-26

## 1. Goal & User Flow

Agencies already close deals in Google Docs, Notion, PandaDoc, or Figma decks. Typing 6–10 milestones one-by-one is the top Day-1 activation friction when bringing a live project into Hex (flagged in both advisor sessions in [product-feedback.md](../product-feedback.md)).

Adding a **deterministic SOW / CSV Milestone Importer** lets teams paste bullets, markdown tables, pipe-separated lines, or drop a local `.csv`/`.tsv`/`.txt` file and seed a project's entire milestone schedule in under 30 seconds — with **zero DB migration** and **zero LLM/AI dependency**.

**Happy path:**
1. User opens `/dashboard/projects/[id]` on an active project and clicks **Import from SOW / CSV** next to **Add Milestone**.
2. Modal leads with **"Paste from Google Docs, Notion, PandaDoc, PDF, or CSV"** — user pastes SOW text (or loads a local `.csv`/`.tsv`/`.txt` file via browser `File.text()` — never uploaded) or clicks **Insert example**.
3. Client-side pure parser (`@hex/core/milestone-import`) parses the input immediately into editable preview rows (`title`, `amount`, `dueDate`, optional `description`) and flags any row warnings (missing amount, currency symbol mismatch, invalid date, unparseable line, **duplicate title** against existing milestones or within the same batch, **`Total`/`Subtotal`/`Tax`/`GST`/`VAT` summary row** auto-flagged/unchecked so users don't double their scope, or `> 50` rows).
4. User reviews/edits any row inline, toggles/removes unwanted rows, sees the exact total of **included** rows in `project.currency` (minor-unit math), and clicks **Import N Milestones**.
5. Single atomic request (`POST /v1/projects/:id/milestones/import`) appends all included milestones as `pending` in order after existing milestones (never replacing or deleting existing rows), writes audit entries, refreshes the project detail view, and closes the modal.

## 2. Scope

- **In scope:**
  - Pure deterministic parser & strict Zod import schema in `@hex/core/milestone-import`:
    - **CSV / TSV** (RFC-4180 quoted commas, optional header row detection for `title`/`milestone`/`phase`/`name`, `amount`/`price`/`fee`/`cost`, `due`/`due date`/`date`, `description`/`notes`).
    - **Markdown tables** (`| Discovery | $4,000 | 2027-01-15 | Brief |`, automatically skipping separator rows like `|---|---|`).
    - **Pipe-delimited lines** (`Discovery | $4,000 | 2027-01-15`).
    - **Bulleted / numbered SOW lines** (`- Discovery — $4,000 (due 2027-01-15)`, `1. Wireframes: $6,500`, `* Launch QA - 2500.50`).
    - **Multi-line PDF / Docs copy-paste** (pairs a standalone title line immediately followed by a standalone amount line like `Discovery\n$4,000`, which is how browsers commonly copy multi-column PDF/Google Docs fee tables).
    - **Safety warnings (non-blocking):**
      - `summary_row`: flags rows matching common table footer labels (`total`, `subtotal`, `sub-total`, `grand total`, `tax`, `gst`, `vat`, `sales tax`, `balance due`, `amount due`) and marks them **unchecked by default** in preview to prevent accidentally doubling project scope.
      - `duplicate_title` / `duplicate_existing`: flags normalized case-insensitive title matches inside the same batch or against the project's existing milestone titles (non-blocking so intentional duplicates like two `"QA"` phases remain allowed).
    - **Exact string-to-minor-unit money parsing** (never `parseFloat * 100`): supports `$`, `A$`, `US$`, `CA$`, `S$`, `€`, `£`, `USD`/`AUD`/`EUR`/`GBP`/`CAD`/`SGD`, comma thousands separators, optional `k` shorthand (e.g. `$4k` → `400000`, `$4.5k` → `450000`), and flags >2 decimal places or currency symbol mismatches against `project.currency` as warnings.
    - **Strict bounds:** max `32_000` input characters, max `50` milestones per import, linear line-by-line parsing (no ReDoS-prone regexes).
  - Atomic bulk insert method `createMany(organizationId, actorId, projectId, items)` on `MilestoneRepository` (`@hex/db`).
  - `POST /v1/projects/:id/milestones/import` Hono route (authenticated, tenant-scoped, CSRF-protected, workspace write-access gated by existing `/v1/*` middleware).
  - Focused `ImportMilestonesModal` component triggered from `/dashboard/projects/[id]` (`project-detail.tsx`).
- **Out of scope:**
  - Database schema changes or migrations (reuses `milestone` and `audit_log` verbatim).
  - Binary `.pdf` / `.docx` upload or AI/LLM extraction (parked as `PF-014`, paired with `PF-008` — reuses this spec's preview contract & API unchanged).
  - Importing `deliverableUrl` / `deliverableLabel` (added per milestone when sending for review).
  - Updating, overwriting, or deleting existing milestones during import (append-only `pending` rows).
  - Uploading or persisting raw SOW text/files on the server.
  - Project creation + milestone import in a single modal (keep Scope tight to existing project detail page).

## 3. Data Model Changes

**None (zero DB migration).** Inserts into existing `milestone` table (all existing Postgres `CHECK` constraints apply: non-empty `title`, `amount_minor >= 0`, `sort_order >= 0`, valid `currency`, `status = 'pending'`).

- **Tenant scoping:** `createMany` runs in a single `db.transaction`, locks the parent `project` row (`WHERE id = $projectId AND organization_id = $organizationId FOR UPDATE`), verifies `assertProjectWritable(parentProject.status)`, reads `COALESCE(MAX(sort_order)::bigint + 1, 0)` scoped by `(projectId, organizationId)`, assigns contiguous `sortOrder` values capped safely (`<= INT4_MAX`), and forces `currency = parentProject.currency` and `status = 'pending'`.
- **Auditability:** In the same transaction, batch-inserts one `milestone.created` audit entry per imported milestone (`{ amountMinor, currency, sortOrder, source: 'sow_import' }`) plus one `milestone.bulk_imported` summary entry (`entityType: 'project'`, `{ count, totalMinor, currency }`). **Never** logs raw SOW text or milestone titles/descriptions.

## 4. API & Contracts

### `POST /v1/projects/:id/milestones/import`
- **Auth:** Requires valid session + active `organizationId` (readable/writable by `owner`, `admin`, `member`, matching `POST /v1/projects/:id/milestones`; respects trial/subscription write guard via `/v1/*` middleware).
- **CSRF:** Protected by existing Hono CSRF middleware on mutating `/v1/*` routes.
- **Request Zod schema (`ImportMilestonesSchema`, `.strict()`):**
  ```ts
  {
    items: z.array(
      z.object({
        title: z.string().trim().min(1).max(160), // rejects control chars
        description: optionalNullableText(4000, 'Description'),
        dueDate: OptionalNullableCalendarDateSchema,
        amountMinor: z.number().int().min(0).max(INT4_MAX),
      }).strict()
    ).min(1, 'At least one milestone is required.').max(50, 'Import at most 50 milestones at a time.')
  }
  ```
- **Responses:**
  - `201 Created`: `{ milestones: MilestoneRecord[], count: number, totalMinor: number, currency: CurrencyCode }` (`Cache-Control: no-store`).
  - `400 VALIDATION_ERROR`: malformed JSON, empty/oversized list, invalid date, non-integer/negative/out-of-range `amountMinor`, or unknown fields.
  - `402 TRIAL_EXPIRED`: workspace billing inactive (handled by existing `/v1/*` middleware).
  - `404 NOT_FOUND`: project does not exist or belongs to another `organizationId`.
  - `409 PROJECT_COMPLETED` / `PROJECT_ARCHIVED`: parent project is not writable (`assertProjectWritable`).
  - `400 VALIDATION_ERROR`: malformed JSON, empty/oversized list, invalid date, non-integer/negative/out-of-range `amountMinor`, unknown fields, or `sortOrder` overflow past `INT4_MAX`.

## 5. Edge Cases & Security

- **Cross-tenant isolation:** Project lock, `MAX(sortOrder)` query, `milestone` insert, and `audit_log` insert are all explicitly scoped by `organizationId`.
- **Financial correctness:** No floating-point arithmetic anywhere — string-based integer parsing for minor units in `@hex/core/milestone-import`, `addMoney()` for batch preview/response totals, safe integer overflow checks, and rejection of negative or `> 2` decimal amounts. Server always stamps `parentProject.currency` (ignores any client-supplied currency).
- **Currency mismatch safety:** If a pasted line explicitly contains `€` or `AUD` on a `USD` project, the parser attaches a warning (`currency_mismatch`) and never silently converts FX.
- **Ambiguous number formats:** Reject/flag ambiguous strings (e.g., `1.234,56`, `$-100`, `12.345`) with a clear warning so the user fixes them explicitly before import.
- **CSV / ReDoS / XSS safety:** Linear character-by-character CSV parser (no catastrophic regexes), hard caps on input length (`32_000` chars), file size (`<= 100 KB` client-side check), and row count (`50`). Preview renders plain React text nodes (no `dangerouslySetInnerHTML`), and titles reject ASCII control characters via `hasControlChars`.
- **All-or-nothing atomicity:** If any row fails validation or DB `CHECK` constraint, zero milestones are created.
- **No partial/duplicate auto-retries:** Disable submit button while request is in flight and only close/refresh on `201`.

## 6. Micro-Task Plan (After Approval)

1. **Task 17.1 (`@hex/core`):** Add `packages/core/src/milestone-import.ts` (Zod schemas + pure CSV/table/bullet parser + string-to-minor-unit money parser + export from `index.ts`) + comprehensive Vitest unit tests.
2. **Task 17.2 (`@hex/db`):** Add `createMany` to `MilestoneRepository` (`project-types.ts`, `milestone-repository.ts`) + atomic transaction/audit/tenant tests.
3. **Task 17.3 (`apps/web` API):** Add `POST /v1/projects/:id/milestones/import` to `apps/web/src/server/routes/milestones.ts` + in-memory `apiApp.request()` tests (auth, cross-tenant `404`, validation, locked project `409`, `201` happy path).
4. **Task 17.4 (`apps/web` UI):** Add `ImportMilestonesModal` component and wire the **Import from SOW / CSV** button into `/dashboard/projects/[id]` (`project-detail.tsx`).
5. **Task 17.5 (Verify & Docs):** Run `finops-review` + `security-audit` checks, run `pnpm verify`, update `docs/product-feedback.md` (`PF-004` → Done) and `docs/architecture.md`, and mark spec Implemented.

## 7. Acceptance Criteria & Tests

- [x] Unit tests in `@hex/core` covering CSV (quoted commas, headers), TSV, markdown tables, pipe lines, bullet/numbered SOW lines, multi-line PDF/Docs paste (`Title\n$4,000`), `Total`/`Subtotal`/`GST`/`VAT` summary-row flagging, duplicate-title detection (within-batch + existing titles), string-to-minor-unit parsing (`$4k`, `$4,250.50`, rejecting `> 2` decimals & negative values), currency mismatch warnings, invalid calendar dates, `> 50` row cap, and `> 32_000` char cap
- [x] Repository tests verifying atomic all-or-nothing `createMany`, contiguous `sortOrder` continuation, cross-tenant `null`, read-only project `409`, currency forced to `parentProject.currency`, and non-PII `audit_log` writes
- [x] API integration tests for `POST /v1/projects/:id/milestones/import` (`201`, `400`, `401`, `404`, `409`)
- [ ] UI smoke check on `/dashboard/projects/[id]` (paste + local `.csv` file + inline edit + remove row + successful import)
- [x] `pnpm verify` exits `0`
