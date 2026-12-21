import type { EmailPort, SendEmailInput, SendEmailResult } from "@hex/core/ports";
import nodemailer from "nodemailer";

export interface SmtpEmailConfig {
  host: string;
  port: number;
  secure?: boolean;
  defaultFrom: string;
  auth?: {
    user: string;
    pass: string;
  };
}

export class SmtpEmailAdapter implements EmailPort {
  private readonly transporter: nodemailer.Transporter;
  private readonly defaultFrom: string;

  constructor(config: SmtpEmailConfig) {
    this.defaultFrom = config.defaultFrom;
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure ?? false,
      auth: config.auth,
    });
  }

  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const info = await this.transporter.sendMail({
      from: input.from ?? this.defaultFrom,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      replyTo: input.replyTo,
    });
    return { messageId: info.messageId };
  }
}
