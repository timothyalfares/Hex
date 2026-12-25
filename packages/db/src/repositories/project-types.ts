import type { IssuerSnapshot } from '@hex/core/business-profile'
import type {
  AgencyChangeOrderStatus,
  ChangeOrderSummary,
  CreateChangeOrderInput,
  PublicApproveChangeOrderInput,
  PublicDeclineChangeOrderInput,
  UpdateChangeOrderInput,
} from '@hex/core/change-orders'
import type { ImportMilestoneItemInput } from '@hex/core/milestone-import'
import type { CurrencyCode } from '@hex/core/money'
import type {
  AgencyMilestoneStatus,
  CreateMilestoneInput,
  CreateProjectInput,
  MilestoneSummary,
  ProjectQuery,
  PublicRequestChangesInput,
  PublicSignOffInput,
  UpdateMilestoneInput,
  UpdateProjectInput,
} from '@hex/core/projects'
import type {
  ChangeOrderStatus,
  InvoiceStatus,
  MilestoneStatus,
  ProjectStatus,
} from '@hex/core/states'

export interface ProjectRecord {
  id: string
  organizationId: string
  clientId: string
  title: string
  description: string | null
  status: ProjectStatus
  currency: CurrencyCode
  portalToken: string
  createdAt: Date
  updatedAt: Date
}

/**
 * Bulk list projection omits `portalToken` so live bearer tokens are only returned
 * on create, detail, and rotate endpoints.
 */
export interface ProjectListItem extends Omit<ProjectRecord, 'portalToken'> {
  clientName: string
  clientCompany: string | null
}

export interface MilestoneRecord {
  id: string
  organizationId: string
  projectId: string
  title: string
  description: string | null
  deliverableUrl?: string | null
  deliverableLabel?: string | null
  dueDate: Date | null
  amountMinor: number
  currency: CurrencyCode
  sortOrder: number
  status: MilestoneStatus
  signedOffAt: Date | null
  signedOffBy: string | null
  revisionNote: string | null
  revisionRequestedAt: Date | null
  billedInvoiceId?: string | null
  lastRemindedAt?: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface ChangeOrderRecord {
  id: string
  organizationId: string
  projectId: string
  title: string
  description: string | null
  deliverableUrl?: string | null
  deliverableLabel?: string | null
  amountDeltaMinor: number
  currency: CurrencyCode
  daysDelta: number
  status: ChangeOrderStatus
  sentAt: Date | null
  approvedAt: Date | null
  approvedBy: string | null
  declinedAt: Date | null
  declinedBy: string | null
  declineNote: string | null
  billedInvoiceId?: string | null
  lastRemindedAt?: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface ProjectDetailRecord {
  project: ProjectRecord
  client: {
    id: string
    name: string
    email: string
    company: string | null
  }
  milestones: MilestoneRecord[]
  summary: MilestoneSummary
  changeOrders: ChangeOrderRecord[]
  changeOrderSummary: ChangeOrderSummary
}

/**
 * Explicit public portal allowlist — intentionally excludes `organizationId`, `projectId`,
 * `createdAt`, `updatedAt`, and `draft` change orders.
 */
export interface PublicPortalChangeOrderDTO {
  id: string
  title: string
  description: string | null
  deliverableUrl?: string | null
  deliverableLabel?: string | null
  amountDeltaMinor: number
  currency: CurrencyCode
  daysDelta: number
  status: Exclude<ChangeOrderStatus, 'draft'>
  sentAt: Date | null
  approvedAt: Date | null
  approvedBy: string | null
  declinedAt: Date | null
  declinedBy: string | null
  declineNote: string | null
}

/**
 * Explicit public portal allowlist — intentionally excludes `organizationId` and `projectId`.
 */
export interface PublicPortalMilestoneDTO {
  id: string
  title: string
  description: string | null
  deliverableUrl?: string | null
  deliverableLabel?: string | null
  dueDate: Date | null
  amountMinor: number
  currency: CurrencyCode
  sortOrder: number
  status: MilestoneStatus
  signedOffAt: Date | null
  signedOffBy: string | null
  revisionNote: string | null
  revisionRequestedAt: Date | null
}

/**
 * Explicit public portal allowlist — intentionally excludes `organizationId`, `projectId`,
 * `clientId`, `pdfStorageKey`, `notes`, `createdAt`, `updatedAt`, and `draft` invoices.
 */
export interface PublicPortalInvoiceDTO {
  id: string
  invoiceNumber: string
  status: Exclude<InvoiceStatus, 'draft'>
  currency: CurrencyCode
  subtotalMinor: number
  taxRateBps: number
  taxMinor: number
  totalMinor: number
  dueDate: Date | null
  issuedAt: Date | null
  paidAt: Date | null
  voidedAt: Date | null
}

export interface PublicPortalInvoiceItemDTO {
  description: string
  quantity: number
  unitPriceMinor: number
  lineTotalMinor: number
}

/** Client-facing invoice document: allowlisted fields only (no org/client ids, ledger or notes). */
export interface PublicPortalInvoiceDetail {
  workspace: { name: string; brandColor: string; logo: string | null }
  client: { name: string; company: string | null }
  projectTitle: string
  invoice: PublicPortalInvoiceDTO
  items: PublicPortalInvoiceItemDTO[]
  issuer: IssuerSnapshot
  /** False for legacy invoices issued before Spec 006 (issuer reflects the current profile). */
  issuerIsSnapshot: boolean
  canPay: boolean
}

export interface PortalCheckoutTarget {
  organizationId: string
  invoiceId: string
  invoiceNumber: string
  amountMinor: number
  currency: CurrencyCode
  customerEmail: string
}

export interface StripeWebhookSettlementInput {
  eventId: string
  organizationId: string
  invoiceId: string
  amountMinor: number
  currency: CurrencyCode
  providerRef: string | null
}

export interface StripeWebhookSettlementResult {
  settled: boolean
  duplicate: boolean
}

export interface PublicPortalView {
  workspace: {
    name: string
    brandColor: string
    logo: string | null
  }
  project: {
    title: string
    description: string | null
    status: Exclude<ProjectStatus, 'archived'>
    currency: CurrencyCode
  }
  client: {
    name: string
    company: string | null
  }
  onlinePaymentsReady?: boolean
  milestones: PublicPortalMilestoneDTO[]
  summary: MilestoneSummary
  changeOrders: PublicPortalChangeOrderDTO[]
  changeOrderSummary: ChangeOrderSummary
  invoices: PublicPortalInvoiceDTO[]
}

export interface ProjectRepository {
  list(
    organizationId: string,
    query: ProjectQuery,
  ): Promise<{ projects: ProjectListItem[]; total: number }>
  findDetailById(organizationId: string, projectId: string): Promise<ProjectDetailRecord | null>
  create(organizationId: string, actorId: string, input: CreateProjectInput): Promise<ProjectRecord>
  update(
    organizationId: string,
    actorId: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectRecord | null>
  transitionStatus(
    organizationId: string,
    actorId: string,
    projectId: string,
    nextStatus: ProjectStatus,
  ): Promise<ProjectRecord | null>
  rotatePortalToken(
    organizationId: string,
    actorId: string,
    projectId: string,
  ): Promise<{ portalToken: string } | null>
}

/**
 * All mutations verify project ownership inside `db.transaction` and throw `RepoError`
 * (`409 PROJECT_ARCHIVED | PROJECT_COMPLETED | MILESTONE_LOCKED`) or `InvalidStateTransitionError`.
 * Returns `null` (or `false` on `delete`) when the project or milestone does not exist in `organizationId`.
 */
export interface ImportMilestonesResult {
  milestones: MilestoneRecord[]
  count: number
  totalMinor: number
  currency: CurrencyCode
}

export interface MilestoneRepository {
  create(
    organizationId: string,
    actorId: string,
    projectId: string,
    input: CreateMilestoneInput,
  ): Promise<MilestoneRecord | null>
  createMany(
    organizationId: string,
    actorId: string,
    projectId: string,
    items: readonly ImportMilestoneItemInput[],
  ): Promise<ImportMilestonesResult | null>
  update(
    organizationId: string,
    actorId: string,
    projectId: string,
    milestoneId: string,
    input: UpdateMilestoneInput,
  ): Promise<MilestoneRecord | null>
  transitionStatus(
    organizationId: string,
    actorId: string,
    projectId: string,
    milestoneId: string,
    nextStatus: AgencyMilestoneStatus,
  ): Promise<MilestoneRecord | null>
  delete(
    organizationId: string,
    actorId: string,
    projectId: string,
    milestoneId: string,
  ): Promise<boolean>
}

export interface ChangeOrderRepository {
  create(
    organizationId: string,
    actorId: string,
    isAdmin: boolean,
    projectId: string,
    input: CreateChangeOrderInput,
  ): Promise<ChangeOrderRecord | null>
  update(
    organizationId: string,
    actorId: string,
    isAdmin: boolean,
    projectId: string,
    changeOrderId: string,
    input: UpdateChangeOrderInput,
  ): Promise<ChangeOrderRecord | null>
  transitionStatus(
    organizationId: string,
    actorId: string,
    isAdmin: boolean,
    projectId: string,
    changeOrderId: string,
    nextStatus: AgencyChangeOrderStatus,
  ): Promise<ChangeOrderRecord | null>
  delete(
    organizationId: string,
    actorId: string,
    projectId: string,
    changeOrderId: string,
  ): Promise<boolean>
}

export interface PortalNotificationTarget {
  workspaceName: string
  projectId: string
  projectTitle: string
  recipientEmail: string
}

/**
 * Public portal operations resolve tenancy strictly from `portalToken` and throw `RepoError`:
 * - `404 NOT_FOUND` for invalid, rotated, `archived` tokens, or missing/cross-project `milestoneId`
 * - `409 PROJECT_COMPLETED` / `409 INVALID_STATE_TRANSITION` when project or milestone cannot transition
 * Also throws `InvalidStateTransitionError` when the milestone is not `ready_for_review`.
 */
export interface PortalRepository {
  getByToken(portalToken: string): Promise<PublicPortalView | null>
  getNotificationTarget?(portalToken: string): Promise<PortalNotificationTarget | null>
  signOffMilestone(
    portalToken: string,
    milestoneId: string,
    input: PublicSignOffInput,
  ): Promise<PublicPortalMilestoneDTO>
  requestMilestoneChanges(
    portalToken: string,
    milestoneId: string,
    input: PublicRequestChangesInput,
  ): Promise<PublicPortalMilestoneDTO>
  approveChangeOrder(
    portalToken: string,
    changeOrderId: string,
    input: PublicApproveChangeOrderInput,
  ): Promise<PublicPortalChangeOrderDTO>
  declineChangeOrder(
    portalToken: string,
    changeOrderId: string,
    input: PublicDeclineChangeOrderInput,
  ): Promise<PublicPortalChangeOrderDTO>
  getInvoiceDetail(portalToken: string, invoiceId: string): Promise<PublicPortalInvoiceDetail>
  getCheckoutTarget(portalToken: string, invoiceId: string): Promise<PortalCheckoutTarget>
  settleStripeWebhookPayment(
    input: StripeWebhookSettlementInput,
  ): Promise<StripeWebhookSettlementResult>
}
