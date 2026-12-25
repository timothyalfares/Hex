# Product Feedback & Improvement Log

Living record of strategic reviews, simulated/real buyer & advisor panels, and user feedback sessions. Items that warrant future work are tracked in the **Improvement Backlog** below so insights aren't lost between specs.

---

## Improvement Backlog

| ID | Recommendation | Raised By | Target Phase | Status |
| :--- | :--- | :--- | :--- | :--- |
| `PF-001` | **30-second Change Order flow** (`< 2 min` from Slack request to shareable client approval link with price + days delta) | Agency Buyer CEO, FinTech Strategy CEO | Phase 1 (Slice 3) | Planned |
| `PF-002` | **Zero-login tokenized client portal (`/p/[token]`)** so clients approve milestones and change orders in one click without creating accounts | Bootstrapped CEO, Agency Buyer CEO | Phase 1 (Slice 2–3) | Planned |
| `PF-003` | **Accounting-friendly CSV/PDF exports** instead of forcing agencies to rip out Xero or QuickBooks | Bootstrapped CEO, Agency Buyer CEO | Phase 1 (Slice 4) | Planned |
| `PF-004` | **Fast SOW-to-milestone importer** (reduce mid-project adoption friction when onboarding live engagements) | FinTech Strategy CEO | Phase 2 | Spec 017 (Draft) |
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
