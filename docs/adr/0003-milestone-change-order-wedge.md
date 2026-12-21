# ADR-0003: Pivot v1 to Milestone Sign-Off & Change-Order Wedge

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

Hex originally planned to launch as a broad HoneyBook-style client hub (bookings, proposals, generic invoicing, client portal) and add milestone sign-offs and scope-creep change orders in Phase 2. Following a 3-perspective CEO assessment recorded in [product-feedback.md](../product-feedback.md) (Session 1), all three perspectives unanimously flagged that:

1. The horizontal client-hub market (HoneyBook, Dubsado, Bonsai, FreshBooks) is crowded and faces low pricing ceilings.
2. Agencies and consulting studios already have Calendly, Linear/Jira, and Xero/QuickBooks and will not rip them out — they **will** pay for a thin commercial layer that stops unbilled scope creep and creates audit-logged sign-offs.
3. Building scheduling/timezone/slot-locking UI before revenue is high scope for low differentiation.

## Decision

Focus **Phase 1 (Launchable v1)** exclusively on the **Milestone Sign-Off, Scope-Creep Change-Order & Triggered Billing** wedge ("Land & Expand"):

- **Phase 1:** Auth/Settings/Clients *(Done)* → Projects, Deliverable Milestones & Tokenized Client Portal (`/p/[token]`) → 30-Second Change Orders → Triggered Milestone/Change-Order Invoicing, Stripe Checkout, Double-Entry Ledger & CSV/PDF Export.
- **Phase 2:** Baseline Proposals that auto-seed milestones upon acceptance, fast SOW-to-milestone import, and durable `pg-boss` reminders.
- **Phase 3:** AWS production deployment (RDS, S3, SQS, SES, Secrets Manager).
- **Phase 4:** Optional expansion — activate dormant scheduling/booking tables, AI change-order drafting (`packages/ai`), Xero/QuickBooks sync, and milestone escrow holds.

## Consequences

- **Zero wasted code:** All Phase 0 and Slice 1 foundations (`organization`, `workspace_settings`, `client`, `project.portalToken`, `milestone`, `change_order`, `invoice`, `payment`, `ledger_entry`, `audit_log`, `@hex/core/money`, `@hex/core/states`) directly power the wedge.
- **Dormant scheduling schema:** `event_type`, `availability_rule`, and `booking` remain in PostgreSQL unused during Phase 1 (no destructive rollback migration needed).
- **Sharper positioning:** Stronger willingness-to-pay and faster time to launchable v1 without competing head-on with Calendly or full ERPs.
