# ADR-0001: Full-Stack TypeScript Monorepo

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

Hex is built by a tech lead using an AI-first engineering workflow, starting simple locally and targeting AWS deployment later. We want high codegen reliability, strict compile-time guardrails, and zero drift between frontend, API, database, and background workers.

## Decision

Use a `pnpm` + Turborepo monorepo with TypeScript across all layers:

- **Frontend:** Next.js 15 (App Router) + Tailwind CSS
- **API:** Hono + Zod mounted inside Next.js at `/api/*` (movable to standalone ECS/Lambda later without rewriting handlers)
- **Database:** PostgreSQL + Drizzle ORM
- **Auth & Multi-Tenancy:** Better Auth with the Organization plugin stored directly in PostgreSQL
- **Quality Gates:** Strict TypeScript (`noUncheckedIndexedAccess`), Biome, Vitest, GitHub Actions CI

## Consequences

- Single language and shared Zod/TypeScript contracts across `apps/web`, `apps/worker`, and packages.
- Self-hosted auth avoids vendor lock-in and works identically offline and on AWS.
- Slightly more upfront workspace setup, offset by fast incremental Turborepo builds and clear architectural boundaries.

## References

- [Tech Stack & Trade-Offs Comparison](../tech-stack.md)
