import type { SubscriptionStatus } from './billing'
import type { CurrencyCode } from './money'

export interface PutObjectInput {
  key: string
  body: Uint8Array
  contentType: string
}

export interface StoredObject {
  key: string
  body: Uint8Array
}

export interface StoragePort {
  putObject(input: PutObjectInput): Promise<{ key: string; url?: string }>
  getObject(key: string): Promise<StoredObject | null>
  deleteObject(key: string): Promise<void>
  exists(key: string): Promise<boolean>
  getPublicUrl?(key: string): string | null
}

export interface SendEmailInput {
  to: string | string[]
  subject: string
  html: string
  text?: string
  from?: string
  replyTo?: string
}

export interface SendEmailResult {
  messageId: string
}

export interface EmailPort {
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>
}

export interface QueueJob<TPayload = unknown> {
  id: string
  name: string
  payload: TPayload
  enqueuedAt: Date
}

export type QueueHandler<TPayload = unknown> = (job: QueueJob<TPayload>) => Promise<void>

export interface QueuePort {
  enqueue<TPayload>(name: string, payload: TPayload): Promise<{ id: string }>
  registerHandler<TPayload>(name: string, handler: QueueHandler<TPayload>): void
}

export interface ClockPort {
  now(): Date
}

export interface CreateCheckoutSessionInput {
  organizationId: string
  invoiceId: string
  invoiceNumber: string
  amountMinor: number
  currency: CurrencyCode
  customerEmail?: string
  successUrl: string
  cancelUrl: string
  idempotencyKey: string
  /** Connected Express account ID for destination charges (Spec 010). */
  destinationAccountId?: string
  /** Optional integer minor-unit platform application fee (`0 <= fee < amountMinor`). */
  applicationFeeMinor?: number
}

export interface CheckoutSessionResult {
  sessionId: string
  checkoutUrl: string
}

export interface VerifiedPaymentWebhookEvent {
  eventId: string
  type: 'checkout.session.completed' | 'checkout.session.expired' | 'ignored'
  sessionId?: string
  paymentIntentId?: string
  amountMinor?: number
  currency?: CurrencyCode
  organizationId?: string
  invoiceId?: string
}

export interface PaymentPort {
  createCheckoutSession(input: CreateCheckoutSessionInput): Promise<CheckoutSessionResult>
  verifyWebhookEvent(rawBody: string, signatureHeader: string): VerifiedPaymentWebhookEvent
}

export interface CreateConnectAccountInput {
  organizationId: string
  email?: string
  businessName?: string
  country?: string
  idempotencyKey?: string
}

export interface ConnectAccountResult {
  accountId: string
  chargesEnabled: boolean
  payoutsEnabled: boolean
  detailsSubmitted: boolean
  disabledReason: string | null
}

export interface CreateConnectOnboardingLinkInput {
  accountId: string
  returnUrl: string
  refreshUrl: string
}

export interface ConnectLinkResult {
  url: string
}

export interface VerifiedConnectWebhookEvent {
  eventId: string
  type: 'account.updated' | 'ignored'
  eventCreatedAt: Date
  organizationId?: string
  accountId?: string
  chargesEnabled?: boolean
  payoutsEnabled?: boolean
  detailsSubmitted?: boolean
  disabledReason?: string | null
}

export interface ConnectPaymentPort extends PaymentPort {
  readonly enabled: boolean
  createConnectAccount(input: CreateConnectAccountInput): Promise<ConnectAccountResult>
  createConnectOnboardingLink(input: CreateConnectOnboardingLinkInput): Promise<ConnectLinkResult>
  createConnectLoginLink(accountId: string): Promise<ConnectLinkResult>
  getConnectAccountStatus(accountId: string): Promise<ConnectAccountResult>
  verifyConnectWebhookEvent(rawBody: string, signatureHeader: string): VerifiedConnectWebhookEvent
}

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetAtMs: number
}

export interface RateLimitPort {
  check(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>
}

export interface CreateBillingCheckoutInput {
  organizationId: string
  organizationName: string
  customerId?: string | null
  customerEmail?: string
  successUrl: string
  cancelUrl: string
  idempotencyKey?: string
}

export interface BillingCheckoutResult {
  sessionId: string
  checkoutUrl: string
  customerId?: string
}

export interface CreateBillingPortalInput {
  customerId: string
  returnUrl: string
}

export interface BillingPortalResult {
  portalUrl: string
}

export interface VerifiedBillingWebhookEvent {
  eventId: string
  type:
    | 'checkout.session.completed'
    | 'customer.subscription.created'
    | 'customer.subscription.updated'
    | 'customer.subscription.deleted'
    | 'invoice.payment_failed'
    | 'ignored'
  eventCreatedAt: Date
  organizationId?: string
  customerId?: string
  subscriptionId?: string
  status?: SubscriptionStatus
  currentPeriodEnd?: Date | null
}

export interface BillingPort {
  readonly enabled: boolean
  createCheckoutSession(input: CreateBillingCheckoutInput): Promise<BillingCheckoutResult>
  createPortalSession(input: CreateBillingPortalInput): Promise<BillingPortalResult>
  verifyWebhookEvent(rawBody: string, signatureHeader: string): VerifiedBillingWebhookEvent
}
