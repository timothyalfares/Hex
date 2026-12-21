# Product Feedback & Improvement Log

Living record of strategic reviews, simulated/real buyer & advisor panels, and user feedback sessions. Items that warrant future work are tracked in the **Improvement Backlog** below so insights aren't lost between specs.

---

## Improvement Backlog

| ID | Recommendation | Raised By | Target Phase | Status |
| :--- | :--- | :--- | :--- | :--- |
| `PF-001` | **30-second Change Order flow** (`< 2 min` from Slack request to shareable client approval link with price + days delta) | Agency Buyer CEO, FinTech Strategy CEO | Phase 1 (Slice 3) | Planned |
| `PF-002` | **Zero-login tokenized client portal (`/p/[token]`)** so clients approve milestones and change orders in one click without creating accounts | Bootstrapped CEO, Agency Buyer CEO | Phase 1 (Slice 2–3) | Planned |
| `PF-003` | **Accounting-friendly CSV/PDF exports** instead of forcing agencies to rip out Xero or QuickBooks | Bootstrapped CEO, Agency Buyer CEO | Phase 1 (Slice 4) | Planned |
| `PF-004` | **Fast SOW-to-milestone importer** (reduce mid-project adoption friction when onboarding live engagements) | FinTech Strategy CEO | Phase 2 | Backlog |
| `PF-005` | **Baseline proposals that auto-seed milestones** upon client acceptance | FinTech Strategy CEO | Phase 2 | Planned |
| `PF-006` | **Native Xero / QuickBooks sync** so Hex acts as the commercial sign-off layer alongside existing accounting ERPs | Agency Buyer CEO, FinTech Strategy CEO | Phase 4 | Backlog |
| `PF-007` | **Milestone escrow holds & instant payouts** (leverage audit-logged approval state machine for higher FinTech pricing power) | FinTech Strategy CEO | Phase 4 | Backlog |
| `PF-008` | **AI change-order drafting** from pasted Slack threads or meeting notes (`packages/ai`) | FinTech Strategy CEO | Phase 4 | Backlog |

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
