export { createDb, type Database } from './client'
export {
  ClientHasLinkedRecordsError,
  ClientNotFoundError,
  DuplicateClientEmailError,
  MilestoneLockedError,
  MilestoneNotFoundError,
  PortalNotFoundError,
  ProjectArchivedError,
  ProjectCompletedError,
  ProjectNotActiveError,
  formatSafeDbError,
  getPostgresErrorCode,
  getPostgresErrorConstraint,
} from './errors'
export { DrizzleClientRepository } from './repositories/client-repository'
export { DrizzleProjectRepository, generatePortalToken } from './repositories/project-repository'
export type {
  MilestoneRecord,
  MilestoneRepository,
  PortalRepository,
  ProjectDetailRecord,
  ProjectListItem,
  ProjectRecord,
  ProjectRepository,
  PublicPortalMilestoneDTO,
  PublicPortalView,
} from './repositories/project-types'
export type {
  ClientRecord,
  ClientRepository,
  MembershipWithOrg,
  WorkspaceOrganizationSummary,
  WorkspaceRepository,
  WorkspaceSettingsRecord,
} from './repositories/types'
export { DrizzleWorkspaceRepository } from './repositories/workspace-repository'
export * as schema from './schema'
