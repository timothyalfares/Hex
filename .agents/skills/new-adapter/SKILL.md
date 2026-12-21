---
name: new-adapter
description: >-
  Use when adding a new infrastructure Port interface or implementing a local
  or AWS concrete adapter (e.g., S3, SES, SQS, Secrets Manager, pg-boss)
  while keeping core and app layers AWS-decoupled.
---

# New Port / Adapter Workflow

Follow this procedure to keep infrastructure boundaries clean as Hex evolves from local adapters to AWS services.

## Steps

1. **Define or Reuse the Port (`packages/core/src/ports.ts`)**
   - Add minimal, driver-agnostic TypeScript interfaces with zero infra or SDK imports.

2. **Implement the Concrete Driver (`packages/adapters`)**
   - Place the adapter under `packages/adapters/src/<domain>/<driver>.ts` (e.g., `storage/s3-storage.ts`, `email/ses-email.ts`, `queue/sqs-queue.ts`).
   - Add only the required concrete SDK dependency to `packages/adapters/package.json` — never to `packages/core` or `apps/*`.
   - Export the adapter class and config type from `packages/adapters/src/index.ts`.

3. **Add Contract & Edge-Case Tests**
   - Add Vitest tests in `packages/adapters/src/__tests__/` verifying the happy path plus failure modes (missing keys, invalid input, path traversal, retries, etc.).

4. **Wire via Environment Factory**
   - Select the concrete adapter inside a thin factory in `apps/web` or `apps/worker` based on env vars (e.g., `STORAGE_DRIVER`, `EMAIL_DRIVER`, `QUEUE_DRIVER`).
   - Business logic and route handlers accept only the abstract Port interface.

5. **Update Docs & Env Template**
   - Document any new environment variables in `.env.example`.
   - Update the Local → AWS Adapter Mapping table in [docs/architecture.md](../../../docs/architecture.md).

6. **Verify Gate**
   - Run `pnpm verify` and confirm exit code `0`.
