import { randomUUID } from "node:crypto";
import type { EmailPort, SendEmailInput, SendEmailResult } from "@hex/core/ports";

export class ConsoleEmailAdapter implements EmailPort {
  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const messageId = `console-${randomUUID()}`;
    console.info("[hex:email:console]", {
      messageId,
      to: input.to,
      subject: input.subject,
    });
    return { messageId };
  }
}
