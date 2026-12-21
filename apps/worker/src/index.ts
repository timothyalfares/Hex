import { ConsoleEmailAdapter, InMemoryQueueAdapter, SmtpEmailAdapter } from "@hex/adapters";
import type { EmailPort, SendEmailInput } from "@hex/core/ports";

function createEmailAdapter(): EmailPort {
  if (process.env.EMAIL_DRIVER === "smtp" && process.env.SMTP_HOST) {
    return new SmtpEmailAdapter({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? "1025"),
      defaultFrom: process.env.EMAIL_FROM ?? "Hex <noreply@hex.local>",
    });
  }
  return new ConsoleEmailAdapter();
}

export function createWorker() {
  const queue = new InMemoryQueueAdapter();
  const email = createEmailAdapter();

  queue.registerHandler<SendEmailInput>("send-email", async (job) => {
    await email.sendEmail(job.payload);
  });

  return { queue, email };
}

function main() {
  createWorker();
  console.info("[hex:worker] started with in-memory queue adapter");

  const shutdown = (signal: string) => {
    console.info(`[hex:worker] received ${signal}, shutting down cleanly`);
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

const isDirectExecution = process.argv[1]?.endsWith("src/index.ts") ?? false;
if (isDirectExecution) {
  main();
}
