import type { BusinessProfileInput } from '@hex/core/business-profile'
import type { CurrencyCode } from '@hex/core/money'
import type {
  ClientQuery,
  CreateClientInput,
  UpdateClientInput,
  UpdateWorkspaceSettingsInput,
  WorkspaceSettingsValues,
} from '@hex/core/schemas'

export interface ClientRecord {
  id: string
  organizationId: string
  name: string
  email: string
  company: string | null
  phone: string | null
  notes: string | null
  createdAt: Date
  updatedAt: Date
}

export interface ClientRepository {
  list(
    organizationId: string,
    query: ClientQuery,
  ): Promise<{ clients: ClientRecord[]; total: number }>
  findById(organizationId: string, id: string): Promise<ClientRecord | null>
  create(organizationId: string, actorId: string, input: CreateClientInput): Promise<ClientRecord>
  update(
    organizationId: string,
    actorId: string,
    id: string,
    input: UpdateClientInput,
  ): Promise<ClientRecord | null>
  delete(organizationId: string, actorId: string, id: string): Promise<boolean>
}

export interface WorkspaceOrganizationSummary {
  id: string
  name: string
  slug: string
  logo: string | null
  createdAt: Date
}

export interface WorkspaceSettingsRecord extends WorkspaceSettingsValues {
  id: string
  organizationId: string
  createdAt: Date
  updatedAt: Date
}

export interface MembershipWithOrg {
  organization: WorkspaceOrganizationSummary
  roles: string[]
}

export interface BusinessProfileRecord {
  legalName: string | null
  taxIdLabel: string
  taxId: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  region: string | null
  postalCode: string | null
  country: string | null
  bankDetails: string | null
  invoiceFooter: string | null
  paymentTermsDays: number
}

export interface OwnedOrgBillingSummary {
  ownedCount: number
  hasActiveStudio: boolean
}

export interface UpdateOrganizationLogoMetadata {
  mimeType: string
  sizeBytes: number
}

export interface UpdateOrganizationLogoResult {
  previousLogo: string | null
  logo: string | null
}

export interface WorkspaceRepository {
  findMembershipWithOrg(userId: string, organizationId: string): Promise<MembershipWithOrg | null>
  listUserOrganizations(userId: string): Promise<MembershipWithOrg[]>
  getOwnedOrgBillingSummary(userId: string): Promise<OwnedOrgBillingSummary>
  getSettings(organizationId: string): Promise<WorkspaceSettingsRecord | null>
  seedDefaultSettings(organizationId: string, defaultCurrency?: CurrencyCode): Promise<void>
  getBusinessProfile(organizationId: string): Promise<BusinessProfileRecord>
  upsertBusinessProfile(
    organizationId: string,
    actorId: string,
    input: BusinessProfileInput,
  ): Promise<BusinessProfileRecord>
  upsertSettings(
    organizationId: string,
    actorId: string,
    input: UpdateWorkspaceSettingsInput,
  ): Promise<WorkspaceSettingsRecord>
  updateOrganizationLogo(
    organizationId: string,
    actorId: string,
    logo: string | null,
    metadata?: UpdateOrganizationLogoMetadata,
  ): Promise<UpdateOrganizationLogoResult>
}
