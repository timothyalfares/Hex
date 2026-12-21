# Tech Stack & Trade-Offs

## Why `docs/tech-stack.md` vs ADRs (`docs/adr/`)?

- **ADRs (`docs/adr/`)** record immutable, point-in-time structural decisions (e.g., monorepo architecture, minor-unit financial ledgers, AWS compute model). When a structural decision changes later, a new ADR supersedes the old one rather than rewriting history.
- **`docs/tech-stack.md`** (this file) is a living engineering handbook comparing each concrete tool in Hex against the main alternatives, documenting why we chose it, its trade-offs, and when we would reconsider it.

---

## Quick Summary Matrix

| Layer | Chosen | Alternatives Considered | Primary Reason |
| :--- | :--- | :--- | :--- |
| **Package Manager** | `pnpm` | `npm`, `Yarn` (Classic / Berry PnP), `Bun` | Strict isolated `node_modules` prevents phantom deps; fast disk-efficient store; clean `workspace:*` protocol. |
| **Monorepo Orchestrator** | `Turborepo` | `Nx`, `Lerna`, raw `pnpm -r` | Dependency-graph execution (`^build`) + caching with minimal configuration. |
| **Language & Runtime** | `TypeScript` (strict, Node 22 LTS) | `Python`, `Go`, `Java` / `C#` | One language across UI, API, DB, worker, and future AWS CDK; mature Node 22 LTS support on AWS. |
| **Frontend Framework** | `Next.js 15` (App Router) + `React 19` | `Vite SPA`, `Remix / React Router v7`, `Astro` | SSR for public booking & client portal pages, strong ecosystem, shadcn/ui compatibility. |
| **Styling** | `Tailwind CSS v4` + `clsx` + `tailwind-merge` | `CSS Modules`, `MUI` / `Ant Design`, `styled-components` | Zero runtime CSS-in-JS (RSC-friendly) and full custom branding for client portals. |
| **API & Validation** | `Hono` + `Zod` | `Next.js Route Handlers` only, `tRPC`, `Express`, `Fastify`, `NestJS` | Web Standard `Request`/`Response`, in-memory tests, portable to ECS/Lambda; runtime + static validation via Zod. |
| **Database** | `PostgreSQL 16` | `MySQL`, `MongoDB`, `SQLite` | ACID transactions, partial unique indexes for slot locks, `JSONB`, `pgvector` option, RDS/Aurora parity. |
| **ORM & DB Driver** | `Drizzle ORM` + `postgres.js` | `Prisma`, `TypeORM`, `Kysely` | Pure TS schema, zero binary engine, inspectable SQL migrations, full Postgres feature support. |
| **Auth & Multi-Tenancy** | `Better Auth` (`organization` plugin) | `Clerk`, `Auth0`, `AWS Cognito`, `NextAuth / Auth.js` | Self-hosted in our own Postgres with real foreign keys to `organization.id`; no per-MAU lock-in. |
| **Linting & Formatting** | `Biome` | `ESLint` + `Prettier` | Single fast Rust binary and one config file replacing two separate toolchains. |
| **Testing** | `Vitest` | `Jest`, `node:test` | Native ESM + TypeScript monorepo support, fast startup, Jest-compatible API. |
| **Local Infra & AWS Decoupling** | `Docker Compose` + Ports & Adapters | Direct AWS dev, `LocalStack` | Fast zero-cloud local dev, Mailpit inbox, mechanical swap to RDS/S3/SES/SQS in Phase 3. |

---

## Detailed Comparisons

### 1. Package Manager

- **Chosen:** `pnpm` (`10.11.0`, pinned via Corepack `packageManager`)
- **Alternatives Considered:** `npm`, `Yarn` (Classic v1 / Berry PnP), `Bun`
- **Why We Chose It:**
  - **Strict isolated `node_modules`:** Unlike `npm` and hoisted `Yarn`, `pnpm` uses symlinks so a package can only import dependencies it explicitly declares in its own `package.json`. This eliminates "phantom dependencies" that work locally and break in CI or when splitting `apps/worker` out later.
  - **Content-addressed global store:** Packages are downloaded once per machine and hardlinked into each repo, making installs fast and disk-efficient.
  - **First-class monorepo workspaces:** The `workspace:*` protocol cleanly links `@hex/core`, `@hex/db`, and `@hex/adapters`.
  - **Node 22 compatibility:** Keeps standard Node semantics without changing the runtime (unlike `Bun`).
- **Trade-offs / When to Reconsider:**
  - Occasionally a legacy third-party package relies on hoisted transitive dependencies and needs a `public-hoist-pattern` rule or explicit dependency entry.
  - `Yarn Berry PnP` offers zero-installs but introduces friction with tools expecting `node_modules` (and `pnpm` gives us strictness without PnP incompatibilities).
  - Reconsider `Bun` only if runtime performance or built-in bundling materially outweighs AWS Node 22 LTS ecosystem maturity.

---

### 2. Monorepo Orchestrator

- **Chosen:** `Turborepo`
- **Alternatives Considered:** `Nx`, `Lerna`, raw `pnpm -r`
- **Why We Chose It:**
  - **Task graph ordering:** Declaring `"dependsOn": ["^build"]` ensures `@hex/core`, `@hex/db`, and `@hex/adapters` are checked/built before `apps/web` and `apps/worker`.
  - **Content-based caching:** Unchanged packages replay cached `typecheck`, `test`, and `build` logs immediately.
  - **Low ceremony:** The entire configuration fits in ~20 lines of `turbo.json`, making it easy for every developer and AI agent to understand.
- **Trade-offs / When to Reconsider:**
  - `Nx` has richer code generators, dependency-graph visualizers, and module-boundary lint plugins, at the cost of significantly more configuration and boilerplate.
  - Raw `pnpm -r` has zero extra tooling, but lacks task caching and fine-grained invalidation as the monorepo grows.
  - Reconsider `Nx` if the repo grows past ~15–20 packages or needs automated affected-test CI across many teams.

---

### 3. Language & Runtime

- **Chosen:** `TypeScript` (strict mode, `noUncheckedIndexedAccess: true`) on `Node.js 22 LTS`
- **Alternatives Considered:** `Python` (FastAPI), `Go`, `Java` / `C#`
- **Why We Chose It:**
  - **Single language end-to-end:** Frontend (`Next.js`), API (`Hono`), DB schema (`Drizzle`), worker (`apps/worker`), tests (`Vitest`), and future AWS IaC (`CDK` / `SST`) all share TypeScript types and Zod schemas with zero translation layer.
  - **Strict compile-time guardrails:** `noUncheckedIndexedAccess` and strict null checks catch missing checks before code runs—especially valuable in an AI-assisted workflow.
  - **AWS LTS maturity:** Node 22 LTS is a first-class runtime on ECS Fargate, AWS Lambda, and CI.
- **Trade-offs / When to Reconsider:**
  - `Go` or `Rust` excel at ultra-low-latency CPU-bound services; `Python` dominates heavy ML/data pipelines. Hex's workload is I/O-bound business logic, billing, and webhooks where single-language velocity wins.
  - Reconsider adding a separate Python/Go service only if we introduce compute-heavy PDF/ML workloads that shouldn't share the Node event loop.

---

### 4. Frontend Framework

- **Chosen:** `Next.js 15` (App Router) + `React 19`
- **Alternatives Considered:** `Vite` SPA, `Remix` / `React Router v7`, `Astro`
- **Why We Chose It:**
  - **Mixed app + public pages:** Hex serves both an authenticated SaaS dashboard and public, link-shared experiences (booking pages `/[orgSlug]/book/[eventSlug]` and branded client portals `/p/[token]`). Server rendering gives fast initial loads and clean link previews.
  - **Ecosystem & AI accuracy:** Next.js + React + shadcn/ui has the strongest component ecosystem and highest codegen reliability.
  - **Server Components:** Keep database reads and secrets on the server while sending minimal JavaScript to clients.
- **Trade-offs / When to Reconsider:**
  - App Router introduces Server/Client boundary rules and caching semantics that add mental overhead compared to a plain `Vite` SPA.
  - Outside Vercel, self-hosting Next.js on AWS requires either a Node container (`ECS Fargate`) or an adapter (`OpenNext` / `SST`).
  - Reconsider `Vite` + separate backend only if we decide we don't need SSR/SEO on public booking and portal pages.

---

### 5. Styling

- **Chosen:** `Tailwind CSS v4` + `clsx` + `tailwind-merge`
- **Alternatives Considered:** `CSS Modules`, `MUI` / `Ant Design`, `styled-components` / `Emotion`
- **Why We Chose It:**
  - **Zero runtime JS:** Compiles away to static CSS, which works cleanly with React Server Components (unlike runtime CSS-in-JS libraries like `styled-components`).
  - **Full brand control:** Client portals need to feel clean and customizable per agency/business rather than looking like generic Material UI.
  - **Safe composition:** `cn()` (`clsx` + `tailwind-merge`) prevents conflicting utility class bugs when building reusable UI components.
- **Trade-offs / When to Reconsider:**
  - Long class strings can hurt readability until repeated patterns are extracted into small React components.
  - `MUI` / `Ant Design` ship complex data grids out of the box, which we can still selectively pair with headless primitives (Radix / shadcn/ui) when needed.

---

### 6. API & Validation

- **Chosen:** `Hono` (mounted at `/api/*`) + `Zod`
- **Alternatives Considered:** Raw `Next.js Route Handlers`, `tRPC`, `Express`, `Fastify`, `NestJS`; validation alternatives `Valibot`, `Yup`
- **Why We Chose It:**
  - **Web Standard APIs:** Hono runs on standard `Request` / `Response`, so handlers work inside Next.js today and can be moved verbatim to standalone **ECS Fargate** or **AWS Lambda** later with zero rewrite.
  - **Clean middleware & webhooks:** Auth/tenant scoping middleware, centralized error handling, and raw-body Stripe webhook verification live cleanly in one router rather than scattered across dozens of Next.js files.
  - **Zero-server unit testing:** Vitest tests call `apiApp.request("/api/health")` directly in memory with no port binding.
  - **Zod:** Single source of truth for runtime request/domain validation and static TypeScript types (`z.infer<typeof ...>`).
- **Trade-offs / When to Reconsider:**
  - `tRPC` gives automatic frontend-to-backend type inference without writing REST contracts, but ties callers to TypeScript clients; plain REST via Hono is easier to expose to external webhooks, mobile clients, or third-party integrations later.
  - Note on `Zod`: `better-call` (inside Better Auth) currently emits a non-blocking peer warning expecting `zod@^4`; we remain on `zod@^3.24.2` for ecosystem stability and can upgrade when all libraries align.

---

### 7. Database

- **Chosen:** `PostgreSQL 16`
- **Alternatives Considered:** `MySQL`, `MongoDB`, `SQLite`
- **Why We Chose It:**
  - **ACID financial integrity:** Multi-table billing operations (creating an invoice, recording a payment, appending `ledger_entry` and `audit_log`) must commit atomically.
  - **Rich relational constraints:** Features like **partial unique indexes** (e.g., `booking_active_slot_uidx` with `WHERE status <> 'cancelled'`) enforce double-booking protection directly in the database.
  - **Flexibility when needed:** `JSONB` stores structured `audit_log` metadata cleanly without sacrificing relational foreign keys, and `pgvector` stays available if Phase 4 adds AI features.
  - **AWS parity:** Maps directly to Amazon RDS or Aurora PostgreSQL.
- **Trade-offs / When to Reconsider:**
  - Heavier to run locally than `SQLite` (requires Docker/Postgres), though Docker Compose makes local setup a single command.
  - `MongoDB` would make ad-hoc documents easier, but weakens the relational constraints and ledger guarantees essential to financial software.

---

### 8. ORM & DB Driver

- **Chosen:** `Drizzle ORM` + `postgres.js`
- **Alternatives Considered:** `Prisma`, `TypeORM`, `Kysely`
- **Why We Chose It:**
  - **SQL-first transparency:** Table definitions are plain TypeScript and `drizzle-kit generate` outputs inspectable SQL migrations (`packages/db/drizzle/`), matching standard database review practices.
  - **Zero binary query engine:** Unlike Prisma's traditional Rust engine, Drizzle is lightweight TypeScript—faster cold starts on AWS Lambda and simpler Docker images on ECS.
  - **First-class Postgres features:** Cleanly expresses partial unique indexes, `onDelete: "restrict"` on append-only financial tables, and strict transactions.
- **Trade-offs / When to Reconsider:**
  - `Prisma` has slightly friendlier auto-generated nested query helpers and a larger beginner tutorial base.
  - `Kysely` is an excellent pure query builder, though Drizzle bundles schema declaration and migration generation in one cohesive tool.

---

### 9. Auth & Multi-Tenancy

- **Chosen:** `Better Auth` (with the `organization` plugin)
- **Alternatives Considered:** `Clerk`, `Auth0`, `AWS Cognito`, `NextAuth / Auth.js`
- **Why We Chose It:**
  - **Data ownership & real foreign keys:** Users, sessions, organizations, memberships, and invitations live inside our own PostgreSQL database. Every business table (`client`, `project`, `invoice`) references `organization.id` directly with SQL integrity.
  - **Built-in B2B multi-tenancy:** The `organization` plugin provides workspaces, roles (`owner`, `admin`, `member`), active-org switching, and invitations without bolting on third-party sync webhooks.
  - **Zero vendor lock-in & offline dev:** Works identically on localhost without cloud accounts or per-MAU SaaS pricing surprises.
- **Trade-offs / When to Reconsider:**
  - Managed providers like `Clerk` or `Auth0` handle pre-built UI widgets, enterprise SSO/SAML, and security patches out of the box, at the cost of external user sync and recurring fees at scale.
  - `AWS Cognito` integrates tightly with IAM/API Gateway, but lacks ergonomic local offline development and native B2B organization workflows.
  - Reconsider adding SSO via an enterprise adapter or managed IdP only if enterprise customers require SAML/SCIM.

---

### 10. Linting & Formatting

- **Chosen:** `Biome`
- **Alternatives Considered:** `ESLint` + `Prettier`
- **Why We Chose It:**
  - **One tool, one config:** Replaces ESLint, Prettier, and import sorting plugins with a single [biome.json](../biome.json).
  - **Speed:** Runs across the entire repo in tens of milliseconds, making `pnpm verify` fast enough to run on every commit and AI-assisted edit.
- **Trade-offs / When to Reconsider:**
  - Smaller specialized plugin ecosystem than ESLint (e.g., fewer niche React/Next.js or framework-specific rules).
  - Reconsider adding targeted ESLint checks only if a specific Next.js or security rule we need isn't covered by Biome.

---

### 11. Testing

- **Chosen:** `Vitest`
- **Alternatives Considered:** `Jest`, `node:test`
- **Why We Chose It:**
  - **Native ESM & TypeScript:** Runs `.ts` tests directly across our ESM workspace packages with zero Babel/ts-jest boilerplate.
  - **Fast feedback:** Sub-second test execution encourages keeping unit tests around `@hex/core` money math, state machines, and Hono routes.
  - **Familiar API:** Jest-compatible assertions (`describe`, `it`, `expect`) mean zero learning curve.
- **Trade-offs / When to Reconsider:**
  - `node:test` requires zero dependencies, but has a smaller ecosystem (mocking, coverage, watch UI) compared to Vitest.
  - End-to-end browser testing (`Playwright`) will complement—not replace—Vitest when UI workflows land in Phase 1.

---

### 12. Local Infra & AWS Decoupling

- **Chosen:** `Docker Compose` (`postgres:16-alpine` + `axllent/mailpit`) + **Ports & Adapters** (`@hex/core/ports`, `@hex/adapters`)
- **Alternatives Considered:** Direct AWS dev account, `LocalStack`
- **Why We Chose It:**
  - **Zero cloud friction:** New contributors and CI can verify domain logic, migrations, and email rendering locally without AWS credentials or cloud bills.
  - **Mailpit:** Captures outbound SMTP emails in a local web UI (`localhost:8025`) so we never accidentally email real clients during development.
  - **Mechanical AWS migration:** Because `apps/*` and `@hex/core` only depend on `StoragePort`, `EmailPort`, and `QueuePort`, Phase 3 swaps local adapters for Amazon **S3**, **SES**, and **SQS** without rewriting business logic.
- **Trade-offs / When to Reconsider:**
  - `LocalStack` emulates AWS APIs directly, which is useful once IAM policies and SQS/S3 SDK specifics need integration testing—so it becomes relevant in Phase 3, not Phase 0.
  - For now, Phase 0 uses `InMemoryQueueAdapter`; Phase 2 will introduce a durable Postgres-backed queue (`pg-boss`) before swapping to SQS in Phase 3.
