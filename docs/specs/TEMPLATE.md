# Spec NNN: <Feature Title>

- **Status:** Draft | Approved | Implemented
- **Phase:** Phase 1 | Phase 2 | Phase 3
- **Date:** YYYY-MM-DD

## 1. Goal & User Flow

Brief summary of the user problem and step-by-step happy path.

## 2. Scope

- **In scope:**
- **Out of scope:**

## 3. Data Model Changes

Tables, columns, indexes, and tenant scoping notes (`organizationId`).

## 4. API & Contracts

Endpoints, request/response Zod schemas, auth requirements, and idempotency keys.

## 5. Edge Cases & Security

- Cross-tenant access checks
- Invalid state transitions
- Duplicate requests / race conditions
- Monetary rounding & currency checks

## 6. Acceptance Criteria & Tests

- [ ] Unit tests in `@hex/core`
- [ ] API/integration tests
- [ ] UI smoke check
- [ ] `pnpm verify` passes
