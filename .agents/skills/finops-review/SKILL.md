---
name: finops-review
description: >-
  Use when implementing or reviewing code that touches money calculations,
  taxes, proposals, invoices, payments, ledger entries, audit logs, booking
  locks, milestones, or change orders to enforce financial correctness.
---

# Financial Correctness & Ledger Review

Audit changes affecting Hex's commercial or financial domain against the invariants in [AGENTS.md](../../../AGENTS.md) and [ADR-0002](../../../docs/adr/0002-financial-data-and-ports-adapters.md).

## Checklist

1. **Integer Minor-Unit Math Only**
   - All monetary calculations use `@hex/core/money` (`money`, `addMoney`, `subtractMoney`, `multiplyMoney`, `calculateTaxMinor`, `sumLineItems`).
   - Flag any floating-point arithmetic on currency decimals, implicit currency coercion, or unvalidated `currency` mixing.
   - Tax rates are stored and passed as integer basis points (`0`–`10000`).

2. **Pure State Machines**
   - Every status transition (`project`, `proposal`, `invoice`, `milestone`, `change_order`) calls the corresponding helper in `@hex/core/states`.
   - Terminal states (`paid`, `void`, `signed_off`, `approved`, `declined`) cannot be reverted.

3. **Atomicity & Immutability**
   - Multi-step financial updates (e.g., record payment → transition invoice to `paid` → append `ledger_entry` + `audit_log`) execute inside a single `db.transaction(...)`.
   - Zero `DELETE` operations on `invoice`, `invoice_item`, `payment`, `ledger_entry`, or `audit_log`. Use `void`, `refunded`, or reversing ledger entries instead.

4. **Idempotency & Concurrency**
   - Payment creation and webhook processors enforce unique `idempotencyKey` and return safely on duplicate delivery.
   - Booking slot creation relies on the database partial unique index (`booking_active_slot_uidx`) and maps unique-violation errors to `409 Conflict`.

5. **Double-Entry Ledger & Audit Trail**
   - Confirm balancing `debit`/`credit` `ledger_entry` rows exist for issued invoices, received payments, refunds, and approved adjustments.
   - Confirm `audit_log` records actor type (`user`, `client`, `system`), actor ID, action, entity type/ID, and relevant metadata for approvals, sign-offs, and financial transitions.

## Validation

- Verify Vitest unit tests cover rounding, currency mismatch, invalid transitions, and duplicate/concurrent requests.
- Confirm `pnpm verify` exits with code `0`.
