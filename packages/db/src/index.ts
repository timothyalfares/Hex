export { createDb, pingDb, type Database } from './client'
export {
  ClientHasLinkedRecordsError,
  DuplicateClientEmailError,
  RepoError,
  formatSafeDbError,
  getPostgresErrorCode,
  getPostgresErrorConstraint,
} from './errors'
export { DrizzleBillingRepository } from './repositories/billing-repository'
export type {
  ApplySubscriptionWebhookInput,
  ApplySubscriptionWebhookResult,
  BillingRecord,
  BillingRepository,
  BillingUsageCounts,
} from './repositories/billing-repository'
export { DrizzleChangeOrderRepository } from './repositories/change-order-repository'
export { DrizzleClientRepository } from './repositories/client-repository'
export {
  DrizzleDashboardRepository,
  buildDashboardOverview,
} from './repositories/dashboard-repository'
export type {
  DashboardOverviewOptions,
  DashboardRepository,
  DashboardSnapshotChangeOrder,
  DashboardSnapshotClient,
  DashboardSnapshotInput,
  DashboardSnapshotInvoice,
  DashboardSnapshotMilestone,
  DashboardSnapshotProject,
} from './repositories/dashboard-repository'
export {
  DrizzleInvoiceRepository,
  MAX_CSV_EXPORT_ROWS,
  buildInvoiceCsv,
} from './repositories/invoice-repository'
export type {
  InvoiceCsvRow,
  InvoiceDetailRecord,
  InvoiceItemRecord,
  InvoiceListItem,
  InvoiceListResult,
  InvoiceRecord,
  InvoiceRepository,
  LedgerEntryRecord,
  PaymentRecord,
} from './repositories/invoice-types'
export { DrizzleMilestoneRepository } from './repositories/milestone-repository'
export {
  DrizzlePortalRepository,
  toPublicChangeOrderDto,
  toPublicInvoiceDto,
  toPublicMilestoneDto,
} from './repositories/portal-repository'
export { DrizzleProjectRepository, generatePortalToken } from './repositories/project-repository'
export type {
  ChangeOrderRecord,
  ChangeOrderRepository,
  MilestoneRecord,
  MilestoneRepository,
  PortalCheckoutTarget,
  PortalNotificationTarget,
  PortalRepository,
  ProjectDetailRecord,
  ProjectListItem,
  ProjectRecord,
  ProjectRepository,
  PublicPortalChangeOrderDTO,
  PublicPortalInvoiceDTO,
  PublicPortalInvoiceDetail,
  PublicPortalMilestoneDTO,
  PublicPortalView,
  StripeWebhookSettlementInput,
  StripeWebhookSettlementResult,
} from './repositories/project-types'
export type {
  BusinessProfileRecord,
  ClientRecord,
  ClientRepository,
  MembershipWithOrg,
  UpdateOrganizationLogoMetadata,
  UpdateOrganizationLogoResult,
  WorkspaceOrganizationSummary,
  WorkspaceRepository,
  WorkspaceSettingsRecord,
} from './repositories/types'
export {
  DrizzleReminderRepository,
  queryLatestReminderAt,
  queryLatestReminderMap,
} from './repositories/reminder-repository'
export type {
  RecordReminderSentInput,
  ReminderRepository,
} from './repositories/reminder-repository'
export { DrizzleTeamRepository } from './repositories/team-repository'
export type {
  TeamInvitationRecord,
  TeamMemberRecord,
  TeamRepository,
} from './repositories/team-types'
export { DrizzleWorkspaceRepository } from './repositories/workspace-repository'
export * as schema from './schema'
