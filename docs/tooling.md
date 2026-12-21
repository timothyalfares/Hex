# Developer Tooling & Guardrails Guide

This handbook explains how Hex's local tooling works so every contributor can inspect, debug, and defend the checks running in `pnpm verify`.

For *why* we chose each tool over alternatives, see [tech-stack.md](./tech-stack.md).

---

## 1. Quality Gate Overview (`pnpm verify`)

Running `pnpm verify` executes four gates in sequence:

```text
pnpm typecheck  ──►  pnpm lint  ──►  pnpm test  ──►  pnpm build
```

- **`pnpm typecheck` (`tsc --noEmit`):** Full cross-file type-graph verification across all 5 packages (ordered via Turborepo).
- **`pnpm lint` (`biome check .`):** Single-pass per-file formatting, import sorting, and lint checks (~50ms across the repo).
- **`pnpm test` (`vitest run`):** Unit tests for pure domain logic (`@hex/core`), adapters (`@hex/adapters`), and in-memory API routes (`@hex/web`).
- **`pnpm build`:** Confirms every package compiles and Next.js (`next build`) produces a production bundle cleanly without needing a live database.

> Biome runs per-file for speed, so it intentionally does not replace cross-file type checking (`tsc`). Both run together on every verification pass and in GitHub Actions CI.

---

## 2. Biome Linting & Formatting (`biome.json`)

> **Why we don't paste all ~150 rules here:** Hardcoding every individual Biome rule name into markdown drifts whenever Biome is upgraded. Instead, this section documents the active configuration, categories, and high-impact rules — and you can query the exact built-in documentation straight from the pinned Biome binary (`pnpm biome explain <ruleName>`).

### Formatting & Import Organization

- **Indentation:** 2 spaces (`indentStyle: "space"`, `indentWidth: 2`)
- **Line width:** 100 characters max
- **Quotes & semicolons:** Single quotes (`'`) and semicolons `asNeeded` (omitted except where JavaScript ASI requires them)
- **Imports (`organizeImports.enabled: true`):** Consistent alphabetical/grouped import ordering to prevent noisy diffs

### Active Rule Categories (`linter.rules.recommended: true`)

| Category | Focus | High-Impact Rule Examples |
| :--- | :--- | :--- |
| **`correctness`** | Real runtime bugs & React mistakes | `noUnusedImports`, `noUnusedVariables`, `noUnreachable`, `useIsNan`, `useExhaustiveDependencies`, `useHookAtTopLevel`, `useJsxKeyInIterable` |
| **`suspicious`** | Risky JS/TS & React patterns | `noExplicitAny`, `noDoubleEquals`, `noArrayIndexKey`, `noDuplicateObjectKeys`, `noDuplicateCase`, `noAsyncPromiseExecutor` |
| **`security`** | Common XSS/eval/link footguns | `noDangerouslySetInnerHtml`, `noGlobalEval`, `noBlankTarget` |
| **`style`** | Idiomatic modern TypeScript | `useNodejsImportProtocol` (`node:fs`, `node:crypto`), `useImportType`, `useConst`, `noVar`, `noNonNullAssertion` |
| **`complexity`** | Unnecessary noise & boilerplate | `noUselessCatch`, `noExtraBooleanCast`, `useOptionalChain`, `noBannedTypes` |
| **`a11y`** | HTML & React accessibility | `useAltText`, `useButtonType`, `useKeyWithClickEvents`, `useValidAriaProps` |
| **`performance`** | Hot-path anti-patterns | `noDelete`, `noAccumulatingSpread` |

### Ignored Paths

`biome.json` skips generated, cached, and local runtime directories:

- `node_modules`
- `.next`
- `.turbo`
- `dist`
- `packages/db/drizzle` (generated SQL migrations)
- `.hex-storage` (local object-storage adapter directory)

### Inspecting & Updating Rules

- **Explain any rule live:** Run `pnpm biome explain <ruleName>` (for example, `pnpm biome explain noExplicitAny`) to print the exact description and good/bad examples from the pinned Biome version (`1.9.4`).
- **Auto-fix safe issues:** Run `pnpm lint:fix` (`biome check --write .`).
- **Disablement policy:** Per [AGENTS.md](../AGENTS.md), do not disable lint rules or weaken strict settings without documenting the decision in an ADR under `docs/adr/`.

---

## 3. TypeScript Strictness (`tsconfig.base.json`)

Every workspace extends `tsconfig.base.json`:

- **`strict: true`:** Enables `strictNullChecks`, `noImplicitAny`, `strictFunctionTypes`, and related safety checks.
- **`noUncheckedIndexedAccess: true`:** Indexing arrays or records (e.g., `items[0]`) includes `undefined` in its type, forcing explicit bounds checks before use.
- **`noImplicitOverride: true`:** Subclass method overrides must carry the `override` keyword.
- **`moduleResolution: "Bundler"` & Internal Packages Pattern:** Workspace packages (`@hex/core`, `@hex/db`, `@hex/adapters`) export raw `.ts` source directly instead of pre-built `dist/` bundles. Next.js (`transpilePackages` in `apps/web/next.config.ts`), Vitest, and `tsx` compile them directly so development never hits stale build artifacts.

---

## 4. Turborepo & Workspace Discovery (`pnpm-workspace.yaml` + `turbo.json`)

### How Turborepo Discovers Packages

Turborepo reads your workspace config automatically rather than maintaining its own package list:

1. Root `package.json` declares `"packageManager": "pnpm@10.11.0"`, so Turborepo reads `pnpm-workspace.yaml` (`apps/*` and `packages/*`).
2. It scans matching folders for `package.json` files and registers them by `"name"` (`@hex/web`, `@hex/worker`, `@hex/core`, `@hex/db`, `@hex/adapters`).
3. It reads `"workspace:*"` links in each package's `dependencies` (and `pnpm-lock.yaml`) to build the task dependency graph.

### Key `turbo.json` Settings

- **`"dependsOn": ["^build"]` / `["^typecheck"]`:** The `^` prefix means "run this task in all workspace dependencies first" (`@hex/core` → `@hex/db` & `@hex/adapters` → `@hex/web` & `@hex/worker`).
- **`"outputs": [".next/**", "!.next/cache/**", "dist/**"]`:** Caches build artifacts while excluding Next.js's internal `.next/cache` to keep cache entries small.
- **`"dev": { "persistent": true, "cache": false }`:** Marks dev servers as long-running and never caches them.
- **Why `lint` isn't in `turbo.json`:** Biome scans the entire repo from root in one ~50ms pass, which is faster than spawning 5 separate package tasks.

### Handy Inspection Commands

- `pnpm turbo ls` — List all discovered workspace packages
- `pnpm turbo build --dry-run` — Preview exact execution order and cache keys without running tasks

---

## 5. Local Infrastructure (`docker-compose.yml`)

Only backing services run in Docker during local development; `apps/web` and `apps/worker` run natively via `pnpm dev` for fast hot-reload and debugging.

| Service | Image | Ports | Purpose | AWS Equivalent (Phase 3) |
| :--- | :--- | :--- | :--- | :--- |
| **`postgres`** | `postgres:16-alpine` | `5432` | Local PostgreSQL database (`hex`/`hex`/`hex`), persisted in `hex_pgdata` volume with `pg_isready` healthcheck. | Amazon RDS / Aurora PostgreSQL |
| **`mailpit`** | `axllent/mailpit:latest` | `1025` (SMTP), `8025` (Web UI) | Captures outbound emails locally (`SmtpEmailAdapter`) with a browser inbox at `http://localhost:8025` so real recipients are never emailed in dev. | Amazon SES |

Start and stop local services with `pnpm infra:up` and `pnpm infra:down`. To wipe local database state and start fresh, run `docker compose down -v`.
