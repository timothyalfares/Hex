import { randomUUID } from "node:crypto";
import type { QueueHandler, QueueJob, QueuePort } from "@hex/core/ports";

/**
 * Lightweight local/test queue implementation.
 * Phase 2: replace with pg-boss backed by PostgreSQL.
 * Phase 3: replace with SqsQueueAdapter backed by Amazon SQS.
 */
export class InMemoryQueueAdapter implements QueuePort {
  private readonly handlers = new Map<string, QueueHandler<unknown>>();

  registerHandler<TPayload>(name: string, handler: QueueHandler<TPayload>): void {
    this.handlers.set(name, handler as QueueHandler<unknown>);
  }

  async enqueue<TPayload>(name: string, payload: TPayload): Promise<{ id: string }> {
    const job: QueueJob<TPayload> = {
      id: randomUUID(),
      name,
      payload,
      enqueuedAt: new Date(),
    };
    const handler = this.handlers.get(name);
    if (handler) {
      await handler(job);
    }
    return { id: job.id };
  }
}
