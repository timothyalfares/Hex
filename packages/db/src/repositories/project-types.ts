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
import type { MilestoneStatus, ProjectStatus } from '@hex/core/states'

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
  dueDate: Date | null
  amountMinor: number
  currency: CurrencyCode
  sortOrder: number
  status: MilestoneStatus
  signedOffAt: Date | null
  signedOffBy: string | null
  revisionNote: string | null
  revisionRequestedAt: Date | null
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
}

/**
 * Explicit public portal allowlist — intentionally excludes `organizationId` and `projectId`.
 */
export interface PublicPortalMilestoneDTO {
  id: string
  title: string
  description: string | null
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

export interface PublicPortalView {
  workspace: {
    name: string
    brandColor: string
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
  milestones: PublicPortalMilestoneDTO[]
  summary: MilestoneSummary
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
 * All mutations verify project ownership inside `db.transaction` and throw:
 * - `ProjectArchivedError` (409) / `ProjectCompletedError` (409) when project is frozen
 * - `MilestoneLockedError` (409) when milestone terms are frozen or delete is disallowed
 * - `InvalidStateTransitionError` (409) on illegal lifecycle transitions
 * Returns `null` (or `false` on `delete`) when the project or milestone does not exist in `organizationId`.
 */
export interface MilestoneRepository {
  create(
    organizationId: string,
    actorId: string,
    projectId: string,
    input: CreateMilestoneInput,
  ): Promise<MilestoneRecord | null>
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

/**
 * Public portal operations resolve tenancy strictly from `portalToken` and throw:
 * - `PortalNotFoundError` (404) for invalid, rotated, or `archived` tokens
 * - `MilestoneNotFoundError` (404) for missing or cross-project `milestoneId`
 * - `ProjectCompletedError` (409) when project is `completed`
 * - `ProjectNotActiveError` (409) when project is `inquiry` or `proposal`
 * - `InvalidStateTransitionError` (409) when milestone is not `ready_for_review`
 */
export interface PortalRepository {
  getByToken(portalToken: string): Promise<PublicPortalView | null>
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
}
