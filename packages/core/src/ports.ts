export interface PutObjectInput {
  key: string;
  body: Uint8Array;
  contentType: string;
}

export interface StoredObject {
  key: string;
  body: Uint8Array;
}

export interface StoragePort {
  putObject(input: PutObjectInput): Promise<{ key: string }>;
  getObject(key: string): Promise<StoredObject | null>;
  deleteObject(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
}

export interface SendEmailResult {
  messageId: string;
}

export interface EmailPort {
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>;
}

export interface QueueJob<TPayload = unknown> {
  id: string;
  name: string;
  payload: TPayload;
  enqueuedAt: Date;
}

export type QueueHandler<TPayload = unknown> = (job: QueueJob<TPayload>) => Promise<void>;

export interface QueuePort {
  enqueue<TPayload>(name: string, payload: TPayload): Promise<{ id: string }>;
  registerHandler<TPayload>(name: string, handler: QueueHandler<TPayload>): void;
}

export interface ClockPort {
  now(): Date;
}
