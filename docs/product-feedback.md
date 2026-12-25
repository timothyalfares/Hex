# Product Feedback & Improvement Log

Living record of strategic reviews, simulated/real buyer & advisor panels, and user feedback sessions. Items that warrant future work are tracked in the **Improvement Backlog** below so insights aren't lost between specs.

---

## Improvement Backlog

| ID | Recommendation | Raised By | Target Phase | Status |
| :--- | :--- | :--- | :--- | :--- |
| `PF-001` | **30-second Change Order flow** (`< 2 min` from Slack request to shareable client approval link with price + days delta) | Agency Buyer CEO, FinTech Strategy CEO | Phase 1 (Slice 3) | Planned |
| `PF-002` | **Zero-login tokenized client portal (`/p/[token]`)** so clients approve milestones and change orders in one click without creating accounts | Bootstrapped CEO, Agency Buyer CEO | Phase 1 (Slice 2–3) | Planned |
| `PF-003` | **Accounting-friendly CSV/PDF exports** instead of forcing agencies to rip out Xero or QuickBooks | Bootstrapped CEO, Agency Buyer CEO | Phase 1 (Slice 4) | Planned |
| `PF-004` | **Fast SOW-to-milestone importer** (reduce mid-project adoption friction when onboarding live engagements) | FinTech Strategy CEO | Phase 2 | Done (Spec 017) |
| `PF-005` | **Baseline proposals that auto-seed milestones** upon client acceptance | FinTech Strategy CEO | Phase 2 | Planned |
| `PF-006` | **Native Xero / QuickBooks sync** so Hex acts as the commercial sign-off layer alongside existing accounting ERPs | Agency Buyer CEO, FinTech Strategy CEO | Phase 4 | Backlog |
| `PF-007` | **Milestone escrow holds & instant payouts** (leverage audit-logged approval state machine for higher FinTech pricing power) | FinTech Strategy CEO | Phase 4 | Backlog |
| `PF-008` | **AI change-order drafting** from pasted Slack threads or meeting notes (`packages/ai`) | FinTech Strategy CEO | Phase 4 | Backlog |
| `PF-009` | **Deliverable proof links & review nudges** (Figma/Loom/staging links on milestones & COs + automated client follow-up emails for stale sign-offs/COs/overdue invoices) | Agency Buyer CEO, Bootstrapped CEO | Phase 2 (Candidate Next) | Done (Specs 013–014; Scheduled Cron Later) |
| `PF-010` | **Signed Approval & Change-Order PDF receipt** (printable/downloadable certificate for Xero/QuickBooks/procurement attachment) | Agency Buyer CEO | Phase 2 | Done (Spec 015) |
| `PF-011` | **Scope-of-Work Baseline Lock + Deposit Trigger** (rethink `PF-005` as fixed milestone phases + optional deposit invoice, *not* a `qty × unitPrice` proposal editor) | FinTech Strategy CEO, Agency Buyer CEO | Phase 2 (Revised `PF-005`) | Proposed |
| `PF-012` | **Live Revenue / Unbilled Scope Overview** (replace `/dashboard` redirect to `/projects` with pending sign-offs, unbilled approved COs, and overdue cash summary) | Bootstrapped CEO, Agency Buyer CEO | Phase 2 | Done (Spec 016) |
| `PF-013` | **Optional preview screenshot on milestones & change orders** (1 `PNG`/`JPEG`/`WebP` image reusing `StoragePort`, locked at sign-off — revisit later by priority) | Agency Buyer CEO, FinTech Strategy CEO | Later | Backlog |
| `PF-014` | **AI PDF / `.docx` SOW drop-to-milestones** (browser-extracted or opt-in zero-retention LLM extraction feeding Spec 017's preview table + import API; skip brittle regex PDF parsing) | Agency Buyer CEO, FinTech Strategy CEO | Later (with `PF-008`) | Backlog |
| `PF-015` | **Remove or ship "Multiple workspaces" claim** (`/` Studio tier & Billing page advertise multiple workspaces, yet there is no workspace switcher or creator UI) | Bootstrapped CEO, Agency Buyer CEO | Pre-Launch Polish | Done (copy aligned) |
| `PF-016` | **Financial copy & jargon accuracy** (separate `Net COs captured` from `Collected (30D)` cash metric; replace `"UTC due date"` with plain copy; unify `Tax (0%)` vs `Tax (0.00%)` across agency & portal invoices; show full portal URL instead of relative `/p/...`) | FinTech Strategy CEO, Agency Buyer CEO | Pre-Launch Polish | Done |
| `PF-017` | **Live UI clipping & mobile responsive polish** (fix `Approved value` subtitle truncation at `1280×800` & `390×844`; add mobile card layout for SOW import preview `< sm`; move `Amount cannot be negative` directly under amount input; visually separate destructive `Rotate link` & `Delete` icons) | Agency Buyer CEO | Pre-Launch Polish | Done |
| `PF-018` | **Flow dead-end & settings friction cleanup** (add `+ New project` CTA on `/dashboard`; make `Invoice` queue link open/prefill invoice modal; make `/dashboard/clients` rows show project count / link to projects; unify or warn on 2 Save buttons in `/dashboard/settings`; add triggered-invoicing hint on `/dashboard/invoices`; consider opening `/demo` on `Agency tab` or keeping clear toggle) | Bootstrapped CEO, Agency Buyer CEO | Phase 2 Polish | Partially Done (client counts & unified Settings save left) |
| `PF-019` | **Wire `replyTo` on all client outbound emails** (`EmailPort` already supports `replyTo`, yet no email route passes it — client replies to invoices/COs/reminders go to `noreply@`!) | Agency Buyer CEO, Bootstrapped CEO | Launch Blocker (Tiny) | Done (Spec 018) |
| `PF-020` | **Explicit sign-off/CO approval attestation checkbox & stronger evidence** (require *"I am authorized to approve..."* checkbox on `/p/[token]` + record minimal approval evidence on receipt/audit log for Stripe Connect disputes; note Privacy Policy) | FinTech Strategy CEO, Agency Buyer CEO | Launch Blocker (Small) | Done (Spec 018) |

---

## Session 1 (2026-12-22) — 3-CEO Strategic Pivot Assessment

**Question:** Should Hex build a broad HoneyBook-style client hub first (bookings + proposals + invoicing + milestones), or pivot to a focused **Milestone Sign-Off & Scope-Creep Change-Order** wedge first?

**Result:** Unanimous **3–0 vote for Option A (Milestone & Change-Order Wedge First)**.

### Bootstrapped Micro-SaaS CEO
- **Vote:** Option A (Niche Wedge First)
- **Key points:** HoneyBook/Bonsai/Dubsado/FreshBooks own the crowded solopreneur hub market. Building availability rules, timezones, and booking slot locks before revenue is a solo-builder scope trap.
- **Core pitch:** *"Capture scope creep and lock milestone sign-offs with an audit trail."*
- **Risk & mitigation:** Agencies won't replace QuickBooks/Xero — position Hex as the sign-off and change-order billing layer with Stripe Checkout + clean CSV/PDF exports.

### 12-Person Agency Buyer CEO (Target Customer)
- **Vote:** Option A (Instant yes at \$79–\$199/mo, specifically \$149/mo)
- **Key points:** Losing 10–20% margin to unbilled scope creep on a \$60k build costs **\$6k–\$12k per project**. Will **not** rip out Xero, Linear, or Calendly (\$12/seat), but **will** buy a thin commercial layer replacing Slack/email approvals.
- **Must-have workflow:** `Slack scope request → 30-second Change Order link → client one-click sign-off (audit-logged) → updated milestone & unlocked invoice.`
- **Do NOT build in v1:** Booking & availability links (`event_type`, `availability_rule`, `booking`).

### FinTech / Scale SaaS CEO
- **Vote:** Option A (Land & Expand)
- **Key points:** Generic client hubs hit ~\$29/mo pricing ceilings; owning client-approved scope, deltas, and milestone payment release supports **\$99–\$299/mo + payment take rate** and future escrow/payout expansion.
- **Architecture note:** Zero Phase 0 or Slice 1 work is wasted; leave booking tables dormant in Postgres.
- **Blind spot flagged:** Mid-project adoption friction — without fast setup (e.g., SOW-to-milestone import) and Xero/QuickBooks compatibility, demos convert poorly to active GMV.

---

## Session 2 (2026-12-25) — Should We Build Spec 013 (Baseline Proposals) Next?

**Question:** Now that Slices 1–12 are shipped (auth, clients, projects, milestones, zero-login `/p/[token]`, change orders, triggered invoicing, double-entry ledger, CSV/invoice PDF, team invites, password recovery, 14-day trial + `$49/mo` Studio plan, Stripe Connect Express payouts, studio logo upload, and interactive 2-tab `/demo`), should Hex build **Spec 013: Baseline Proposals & Auto-Seeded Milestones** next — and if so, *how*?
**Participants / Personas:** Bootstrapped Micro-SaaS CEO, 12-Person Agency Buyer CEO, FinTech / Scale SaaS CEO

**Result:** **0–3 vote against shipping Spec 013 *as currently drafted*.** All three flagged that a `qty × unitPrice` proposal editor *without* deposit invoicing lands in a "dead zone" — heavy to build, weak against PandaDoc/Qwilr/Google Docs, and missing real Day-1 agency friction.

### Bootstrapped Micro-SaaS CEO
- **Vote:** Defer proposals — go get 5–10 paying studios first, or pick a tiny high-leverage polish slice.
- **Key points:** Hex is already launch-ready (`Specs 001–012`). Building a full proposal editor right now risks becoming a "feature shelter" away from distribution and sales calls.
- **What I *would* build if coding this week:** Automated **pending-review / overdue nudges** (`PF-009`) + a real **Scope & Cash Dashboard** at `/dashboard` (`PF-012`) so trial users immediately feel ROI in the first 30 seconds.

### 12-Person Agency Buyer CEO (Target Customer)
- **Vote:** No to a generic proposal builder — **yes** only to what replaces Slack chasing & copy-paste setup.
- **Key points:**
  - *"We already close deals with Google Docs, Figma decks, or PandaDoc SOWs. I won't move my sales deck into a plain line-item table in Hex."*
  - *"My real Day-1 friction on `/p/[token]` is: where do I put the **Figma / Loom / staging URL** for the milestone I want signed off, how do I get a **signed approval/change-order PDF** for our bookkeeper, and how do I stop manually chasing clients for sign-off?"*
  - *"And agencies think in **fixed milestone phases** (`Discovery — $4k`, `UI Design — $12k`), NOT `qty × unitPrice` SKUs with line-item tax."*
- **What *would* make me use Proposals:** Paste/import an existing SOW (`PF-004`) OR a dead-simple **Baseline Scope Sheet** (phases + deposit % + one-click client lock-in → project goes live).

### FinTech / Scale SaaS CEO
- **Vote:** Conditional YES — **only** if reshaped into **"Baseline Scope Lock + Deposit Capture"** (`PF-011`).
- **Key points:**
  - Generic proposals are a commodity; **owning the signed `v0` baseline + upfront deposit** is a moat (every later Change Order diffs against the approved baseline, and Stripe Connect captures **100% of project GMV**, not just mid-project milestones).
  - As drafted, Spec 013 **excludes** deposit auto-invoicing — cutting the exact piece that increases revenue/GMV capture and agency willingness to pay.
- **Recommendation:** Either pause proposals until after first paying customers tell us what blocked activation, **or** strip out `qty × unitPrice`/line-item bloat and pair Baseline Scope Acceptance with an automatic **Deposit Invoice** trigger.

### Consensus Next-Slice Options
1. **Option A — Close the Day-1 Sign-Off Loop (`PF-009` + `PF-010`):** Deliverable/preview links on milestones & COs + signed approval/CO printable certificate + manual "Send reminder" / overdue nudge flow (smallest, highest immediate agency delight).
2. **Option B — Reshape Spec 013 into "Baseline Scope Lock + Deposit" (`PF-011`):** Simplify items to fixed milestone phases (no `qty × unitPrice` clutter), add optional Deposit `%`/fixed invoice auto-draft on accept, and keep `/p/[token]` one-click approval.
3. **Option C — Fast SOW-to-Milestone Importer (`PF-004`):** Paste bullets / CSV / SOW text to seed a project's milestones in 30 seconds — solves mid-project onboarding without forcing agencies to leave PandaDoc/Google Docs.
4. **Option D — Ship original Spec 013 as drafted:** Keep full `proposal` + `proposal_item` schema (`qty × unitPrice`, tax, expiry) with deposit out of scope.

---

## Session 3 (2026-12-25) — Should Deliverable Proof Include Screenshot Uploads?

**Question:** For Spec 014 (`PF-009` Part 2), should Hex ship only external deliverable URLs (Figma/Loom/staging), or also allow uploading a preview screenshot right on milestones & change orders?
**Participants / Personas:** Bootstrapped Micro-SaaS CEO, 12-Person Agency Buyer CEO, FinTech / Scale SaaS CEO

**Result:** **Unanimous 3–0 YES** — ship **optional** `deliverableUrl` + **1 optional preview screenshot** (`PNG`/`JPEG`/`WebP`, ≤ 4 MB, SVG blocked) rather than building a multi-file attachment gallery.
- **Agency Buyer CEO:** Clients review `/p/[token]` on mobile; Figma logins fail half the time. An inline screenshot next to **Sign off** speeds up approvals and makes Hex look 10x more polished.
- **Bootstrapped CEO:** Big demo/screenshot win while reusing existing `StoragePort` + `VercelBlobStorageAdapter` + magic-byte checks (Spec 011). Cap trial preview images (`20`) and leave both fields strictly optional.
- **FinTech CEO:** Immutable screenshot locked at `signed_off`/`approved` creates much stronger Stripe Connect dispute evidence than a mutable Figma URL. Documented trade-off: existing Blob store uses `access: 'public'` with unguessable UUID keys (capability-URL MVP); swap to private Blob + proxied reads later for strict NDA/enterprise tiers.
- **Decision:** Keep **Spec 014** lean with optional **deliverable URL only** (0 new API routes, 2 nullable columns); park optional preview screenshot upload in backlog as **`PF-013`** for later prioritization.

---

## Session 4 (2026-12-26) — Spec 017 (`PF-004`): Paste/CSV vs PDF/DOCX vs AI SOW Importer?

**Question:** Since agency SOWs usually live in signed PDFs, Google Docs, or `.docx` files, should Spec 017 ship as **Option A** (lean paste + CSV + multi-line PDF-copy support), **Option B** (browser-side regex `.pdf`/`.docx` extraction), or **Option C** (AI LLM extraction from PDF/DOCX)?
**Participants / Personas:** Bootstrapped Micro-SaaS CEO, 12-Person Agency Buyer CEO, FinTech / Scale SaaS CEO

**Result:** **Unanimous 3–0 YES to Option A now, skip Option B, defer Option C to `PF-014` (paired with `PF-008`).** All three agreed brittle regex PDF parsing erodes Day-1 trust, while Option A locks in the right human-in-the-loop preview and atomic import contract with zero new dependencies.

### Bootstrapped Micro-SaaS CEO
- **Vote:** Option A now (ship today, zero new deps).
- **Key points:** Avoids PDF/ZIP parser bloat and LLM API bills before paying studios prove demand. Don't over-engineer regex heuristics — keep the parser simple and let the editable preview table absorb edge cases.
- **Warning:** Don't hide behind another feature after Spec 017; put Specs 001–017 in front of 5–10 real studios before building AI extraction.

### 12-Person Agency Buyer CEO (Target Customer)
- **Vote:** Conditional YES to Option A — *if* it feels built for SOWs, not just CSV spreadsheets.
- **Key points:**
  - *"If the button says 'Import CSV', my reaction is 'I have a PandaDoc PDF, not a CSV.' Lead with **'Paste from Google Docs, Notion, PandaDoc, PDF, or CSV'**."*
  - Support **multi-line copy-paste** (`Title` on line 1, `$4,000` on line 2 — what PDFs and Docs actually put on the clipboard) and a **duplicate-title warning** if someone re-pastes after editing.
  - *"A failed non-AI PDF upload (Option B) looks broken and loses trust immediately. I'd rather paste cleanly today and get a truly smart AI PDF drop later (Option C)."*

### FinTech / Scale SaaS CEO
- **Vote:** Option A now, **hard no** on Option B, save AI extraction for **`PF-014`**.
- **Key points:**
  - Option A establishes the exact canonical import contract (`ParsedMilestoneRow[]` → mandatory human review → atomic minor-unit `POST /v1/projects/:id/milestones/import` with non-PII `audit_log`) that future AI extraction can plug into unchanged.
  - **FinOps edge case caught:** Real SOW fee tables almost always end with **`Total` / `Subtotal` / `GST` / `VAT` / `Tax`** rows. If imported blindly, studios accidentally **double their project value** — detect and flag/warn summary rows in the preview table.
  - **Privacy note for future `PF-014`:** Signed SOWs contain confidential pricing, client PII, and NDAs; future LLM extraction must use zero-retention processing + explicit opt-in consent + never auto-commit amounts without human confirmation.

### Action Items Logged
- **Spec 017 updated:** SOW-first copy, multi-line PDF/Docs paste support, non-blocking duplicate-title warning, and **`Total`/`Subtotal`/`Tax`/`GST`/`VAT` summary-row warning** (auto-flagged / unchecked).
- **Backlog updated:** Added **`PF-014`** (AI PDF/DOCX SOW drop reusing Spec 017's contract).

---

## Session 5 (2026-12-26) — Live App Walkthrough by the 3-CEO Panel (`localhost:3000`)

**Question:** Now that Specs 000–017 are shipped (including the SOW importer), what do the 3 CEOs actually think after clicking through every screen of the live app (`/`, `/demo`, `/dashboard`, `/dashboard/projects/[id]`, SOW importer modal, `/p/[token]`, `/dashboard/invoices`, `/dashboard/clients`, `/dashboard/settings/*`)?
**Participants / Personas:** Bootstrapped Micro-SaaS CEO, 12-Person Agency Buyer CEO, FinTech / Scale SaaS CEO

**Result:** **Strong product-market fit feel on the core wedge — ship after fixing 1 trust-mismatch + a tiny polish pass (`PF-015`–`PF-017`), NOT another big feature.** Zero console errors and zero broken flows across all routes; every issue found is polish, copy honesty, or small workflow friction.

### What All 3 CEOs Loved (Keep Untouched)
- **`/` positioning:** *"Get milestones signed. Bill scope creep in 30 seconds."* + Slack callout + `$33,600/yr` ROI calculator + `$49/mo · 0% fee` framing.
- **`/demo`:** Two-tab Agency ↔ Client live sync (`Northstar Studio` / `Maya Lin · Meridian Health`) with `Immutable audit log`.
- **`/p/[token]`:** Zero-login clarity, `Needs your attention` jump link, deliverable button next to `Approve & Sign Off`, and `Record PDF` even on declined COs.
- **Commercial depth:** `Setup 3/4` bar + `Approved & unbilled scope` queue on `/dashboard`, `Double-entry ledger` on invoice detail, `Role permissions` cards on Team settings, and `Import from SOW / CSV` auto-skipping `Total` rows.

### Bootstrapped Micro-SaaS CEO
- **Verdict:** **Stop building new features and go sell it** — right after fixing 1 embarrassing mismatch (`PF-015`).
- **Top catches:**
  - **Promise vs app mismatch (`PF-015`):** Both `/` Pricing (`Studio` tier) and Billing (`Workspaces: 1 trial`) advertise **multiple workspaces**, yet there is no workspace switcher or "+ New workspace" UI anywhere. Fix the copy *today* (or ship a switcher later) — nothing breaks trust faster during a trial than advertising a button that doesn't exist.
  - **`/dashboard` needs a primary `+ New project` button** instead of duplicating nav links (`Invoices` / `Projects`), and `/dashboard/invoices` should add a 1-line note explaining invoices are triggered from approved project items.
  - **Billing note:** Landing page shows `Invoice #HEX-0001` while the app defaults to `INV-0001` — tiny consistency fix.

### 12-Person Agency Buyer CEO (Target Customer)
- **Verdict:** *"I'd pay `$49/mo` today without thinking twice — it already feels 10x tighter than HoneyBook for a studio. Fix the little rough edges that make me pause."*
- **Top catches:**
  - **Visual polish (`PF-017`):** `Approved value` clips to `Milestones $1,400.00 · CO +$4...` right on desktop `1280×800` (and `Signed off milestones & C...` on mobile `/p/[token]`). The SOW importer modal is great on desktop, but its `680px` table scrolls horizontally on mobile (`390×844`). Move `Amount cannot be negative` right beneath the amount input.
  - **Scary buttons next to everyday ones:** `Rotate link` sits right next to `Open portal`, and the `Delete` trash icon sits right next to `Edit` on `/dashboard/clients`.
  - **Client directory dead end (`PF-018`):** Clicking a client row on `/dashboard/clients` does nothing and shows no project count or billed total.
  - **Two Save buttons on General settings (`PF-018`):** I'd definitely edit both `Billing defaults` and `Business profile` and only click the bottom button — losing the top half.
  - **Relative portal link:** `Client portal link` displays `/p/im1c...` instead of the full URL (`https://...`), which makes it look unfinished when I double-check before pasting into Slack.
  - **`/demo` opening tab:** Consider defaulting to `Agency tab` or making the Agency toggle louder so agency buyers see how *they* send a CO in 30 seconds before jumping to the client view.

### FinTech / Scale SaaS CEO
- **Verdict:** **Audit trail, immutability, and double-entry ledger look enterprise-grade.** Clean up 3 small financial-clarity items before scaling paid GMV:
- **Top catches:**
  - **Metric semantics bug (`PF-016`):** On `/dashboard`, the `COLLECTED (30D)` card reads `$1,250.00` with subtext `Net COs captured: $400.00` — even though `$250` of those COs were paid and `$150` are still **unbilled**! Don't mix *cash collected* with *approved CO scope* inside the same KPI card; give COs their own sub-label or move it beside `Approved / Unbilled`.
  - **Engineering jargon:** Replace `"Sent invoices past their UTC due date"` with `"Sent invoices past due"` (agency owners don't want to read `"UTC"`).
  - **Tax formatting mismatch:** Portal invoice renders `Tax (0.00%)` while agency dashboard renders `Tax (0%)` — unify to one formatter.
  - **Action queue deep link (`PF-018`):** Clicking `Invoice` on an `Approved & unbilled scope` row should jump straight into the open `GenerateInvoiceModal` (e.g., `?action=invoice`) to shave clicks off cash collection.

### Recommended Next Move
- **Option 1 (Recommended — 1 tiny PR, ~30 min):** Ship **`PF-015` + `PF-016` + `PF-017` ("Pre-Launch Polish Pack")** — zero DB migration, high perceived trust & finish, then go onboard 5–10 real studios!
- **Option 2:** Also fold in the quick UX wins from **`PF-018`** (`+ New project` on `/dashboard`, `?action=invoice` deep link, 1-line Invoices hint, safer `Rotate link` separation).
- **Option 3:** Park polish and move to **Baseline Scope Lock + Deposit (`PF-011`)** or **deploy + customer outreach**.

---

## Session 6 (2026-12-26) — Deal-Breaker Check: What Stops Each CEO From Pulling Out Their Card *Today*?

**Question:** Considering everything live (`Specs 000–017` + Session 5 polish) and what's still in the pipeline (`PF-011`, `PF-013`, `PF-014`, crons, Sentry, Xero/QBO), what is each CEO's **actual deal breaker** to sign up and pay `$49/mo` *today*?
**Participants / Personas:** Bootstrapped Micro-SaaS CEO, 12-Person Agency Buyer CEO, FinTech / Scale SaaS CEO

**Result:** **All 3 would start a 14-day trial today — and flagged 4 specific gaps that stop them from putting *real client money* through Hex on Day 1** (2 tiny code fixes verified in the repo + 1 operational check + 1 real v1.1 wedge feature).

### 12-Person Agency Buyer CEO — **"I sign up at `$49/mo`, *except*..."**
1. **DEAL BREAKER #1 — Client replies vanish to `noreply@` (`PF-019`, verified):** Checked the codebase — `EmailPort` already supports `replyTo`, **but zero client email routes pass it**. The first time a client replies *"Can you send this invoice to AP@acme.com?"* and it bounces, I stop using Hex immediately. *(Tiny ~20-min fix!)*
2. **DEAL BREAKER #2 — Can't take a 50% upfront deposit cleanly (`PF-011`):** Every `$15k–$60k` build starts with a deposit *before* work starts. Today I'd have to invent a fake `"Deposit"` milestone and ask the client to *"sign off completed work"* just to pay me — weird and unprofessional.
3. **NOT deal breakers at `$49/mo`:** AI PDF/DOCX drop (`PF-014`), preview screenshots (`PF-013`), automated crons, Xero sync *(CSV is fine at `$49/mo`)*, or custom domains *(nice-to-have for `$99–$149/mo` tier later)*.

### FinTech / Scale SaaS CEO — **"I won't run `$20k+` through Stripe Connect without..."**
1. **DEAL BREAKER #1 — Weak e-sign & dispute evidence on `/p/[token]` (`PF-020`, verified):** Today signing off a milestone or approving a `$6k` Change Order only collects a typed `signerName` — **no explicit authorization checkbox** (*"I am authorized to approve this scope & price change and understand this triggers billing"*) and no request/attestation metadata on the audit trail or PDF receipt. That hurts in a Stripe Connect chargeback or client dispute.
2. **DEAL BREAKER #2 — No live Stripe Connect E2E check + error monitoring:** Zero Sentry/alerting in `apps/web` and Stripe/Connect webhooks haven't been exercised end-to-end on staging yet. Never route real customer revenue through an unmonitored webhook pipeline.
3. **Second-wave moat (not Day-1 blocker):** Deposit capture (`PF-011`) to own 100% of project GMV, and Xero/QBO sync when jumping from `$49/mo` → `$149/mo`.

### Bootstrapped Micro-SaaS CEO — **"Don't wait on big features — ship the 2 tiny fixes, then sell."**
- **Real deal breaker to *launch*:** `PF-019` (`replyTo` black hole) + live Sentry/staging E2E test of all 3 Stripe webhooks.
- **Stop using the backlog as shelter:** Do **not** delay outreach for `PF-013`, `PF-014`, crons, AWS Phase 3, or even `PF-011` until you hear real prospects say *"I'd pay if you had deposit invoices."*
- **Recommended 48-hour sequence before taking paid card #1:**
  1. Ship **`PF-019`** (`replyTo` on all client emails — tiny, zero migration).
  2. Ship **`PF-020`** (authorization checkbox on `/p/[token]` sign-off & CO approval + receipt wording).
  3. Wire **error monitoring (Sentry)** + run **1 full staging E2E test** (signup → SOW import submit → portal sign-off → Stripe Connect payout).
  4. **Go sell to 10 agencies** — build **`PF-011` (Deposit Invoice)** first if it's the #1 objection you actually hear on calls.

---

## Future Session Template

```markdown
## Session N (YYYY-MM-DD) — <Topic>

**Question:** <Decision or hypothesis under review>
**Participants / Personas:** <Users, customers, advisors, or AI reviewer roles>

### Findings & Recommendations
- **Key takeaway:**
- **Trade-offs / blind spots:**
- **Action items logged to Backlog:** (`PF-NNN`)
```
