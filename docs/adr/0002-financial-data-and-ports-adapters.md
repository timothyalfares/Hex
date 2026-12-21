# ADR-0002: Financial Data Invariants and Ports & Adapters

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

Hex handles bookings, proposals, invoices, payments, and future milestone change orders. Coming from financial-software engineering standards, we want production-grade correctness from day one while staying decoupled from AWS services during early development.

## Decision

1. **Minor-unit currency math:** All money fields use integer minor units (`*_minor`) plus ISO currency codes. Tax rates use integer basis points (`*_bps`). All arithmetic flows through `@hex/core/money`.
2. **Append-only financial records:** `ledger_entry` and `audit_log` are append-only. Invoices and payments are never hard-deleted; payments carry a unique `idempotency_key`.
3. **Pure state machines:** Lifecycle transitions live in `@hex/core/states` and reject invalid moves explicitly.
4. **Ports & Adapters:** Infrastructure dependencies (`StoragePort`, `EmailPort`, `QueuePort`, `ClockPort`) are defined in `@hex/core/ports` and implemented in `@hex/adapters`. Local adapters run with zero cloud accounts; AWS adapters (S3, SES, SQS) drop in during Phase 3.

## Consequences

- Eliminates floating-point rounding bugs and accidental cross-currency math.
- Preserves a full audit trail compatible with future compliance and reconciliation features.
- Keeps local dev and CI fast and offline-friendly while keeping the AWS migration path mechanical.
