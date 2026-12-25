import { computeTrialEndsAt, isStudioActive } from '@hex/core/billing'
import type { BusinessProfileInput } from '@hex/core/business-profile'
import type { CurrencyCode } from '@hex/core/money'
import {
  type UpdateWorkspaceSettingsInput,
  WORKSPACE_SETTINGS_DEFAULTS,
  parseRoleList,
} from '@hex/core/schemas'
import { and, asc, eq } from 'drizzle-orm'
import type { Database } from '../client'
import { auditLog, member, organization, workspaceSettings } from '../schema'
import type {
  BusinessProfileRecord,
  MembershipWithOrg,
  OwnedOrgBillingSummary,
  UpdateOrganizationLogoMetadata,
  UpdateOrganizationLogoResult,
  WorkspaceRepository,
  WorkspaceSettingsRecord,
} from './types'

function mapBusinessProfile(
  row: typeof workspaceSettings.$inferSelect | undefined,
): BusinessProfileRecord {
  return {
    legalName: row?.legalName ?? null,
    taxIdLabel: row?.taxIdLabel ?? 'ABN',
    taxId: row?.taxId ?? null,
    addressLine1: row?.addressLine1 ?? null,
    addressLine2: row?.addressLine2 ?? null,
    city: row?.city ?? null,
    region: row?.region ?? null,
    postalCode: row?.postalCode ?? null,
    country: row?.country ?? null,
    bankDetails: row?.bankDetails ?? null,
    invoiceFooter: row?.invoiceFooter ?? null,
    paymentTermsDays: row?.paymentTermsDays ?? 14,
  }
}

function mapSettingsRow(row: typeof workspaceSettings.$inferSelect): WorkspaceSettingsRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    defaultCurrency: row.defaultCurrency as CurrencyCode,
    brandColor: row.brandColor,
    invoicePrefix: row.invoicePrefix,
    defaultTaxRateBps: row.defaultTaxRateBps,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export class DrizzleWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly db: Database) {}

  async findMembershipWithOrg(
    userId: string,
    organizationId: string,
  ): Promise<MembershipWithOrg | null> {
    const rows = await this.db
      .select({
        role: member.role,
        orgId: organization.id,
        orgName: organization.name,
        orgSlug: organization.slug,
        orgLogo: organization.logo,
        orgCreatedAt: organization.createdAt,
      })
      .from(member)
      .innerJoin(organization, eq(member.organizationId, organization.id))
      .where(and(eq(member.userId, userId), eq(member.organizationId, organizationId)))
      .limit(1)

    const row = rows[0]
    if (!row) return null

    return {
      organization: {
        id: row.orgId,
        name: row.orgName,
        slug: row.orgSlug,
        logo: row.orgLogo,
        createdAt: row.orgCreatedAt,
      },
      roles: parseRoleList(row.role),
    }
  }

  async listUserOrganizations(userId: string): Promise<MembershipWithOrg[]> {
    const rows = await this.db
      .select({
        role: member.role,
        orgId: organization.id,
        orgName: organization.name,
        orgSlug: organization.slug,
        orgLogo: organization.logo,
        orgCreatedAt: organization.createdAt,
      })
      .from(member)
      .innerJoin(organization, eq(member.organizationId, organization.id))
      .where(eq(member.userId, userId))
      .orderBy(asc(organization.name), asc(organization.id))

    return rows.map((row) => ({
      organization: {
        id: row.orgId,
        name: row.orgName,
        slug: row.orgSlug,
        logo: row.orgLogo,
        createdAt: row.orgCreatedAt,
      },
      roles: parseRoleList(row.role),
    }))
  }

  async getOwnedOrgBillingSummary(userId: string): Promise<OwnedOrgBillingSummary> {
    const rows = await this.db
      .select({
        role: member.role,
        plan: workspaceSettings.plan,
        subscriptionStatus: workspaceSettings.subscriptionStatus,
      })
      .from(member)
      .leftJoin(workspaceSettings, eq(workspaceSettings.organizationId, member.organizationId))
      .where(eq(member.userId, userId))

    let ownedCount = 0
    let hasActiveStudio = false
    for (const row of rows) {
      if (!parseRoleList(row.role).includes('owner')) continue
      ownedCount += 1
      if (
        row.plan !== null &&
        row.subscriptionStatus !== null &&
        isStudioActive({ plan: row.plan, subscriptionStatus: row.subscriptionStatus })
      ) {
        hasActiveStudio = true
      }
    }
    return { ownedCount, hasActiveStudio }
  }

  async getSettings(organizationId: string): Promise<WorkspaceSettingsRecord | null> {
    const rows = await this.db
      .select()
      .from(workspaceSettings)
      .where(eq(workspaceSettings.organizationId, organizationId))
      .limit(1)
    return rows[0] ? mapSettingsRow(rows[0]) : null
  }

  async seedDefaultSettings(
    organizationId: string,
    defaultCurrency: CurrencyCode = WORKSPACE_SETTINGS_DEFAULTS.defaultCurrency,
  ): Promise<void> {
    await this.db
      .insert(workspaceSettings)
      .values({
        organizationId,
        defaultCurrency,
        brandColor: WORKSPACE_SETTINGS_DEFAULTS.brandColor,
        invoicePrefix: WORKSPACE_SETTINGS_DEFAULTS.invoicePrefix,
        defaultTaxRateBps: WORKSPACE_SETTINGS_DEFAULTS.defaultTaxRateBps,
        trialEndsAt: computeTrialEndsAt(new Date()),
      })
      .onConflictDoNothing({ target: workspaceSettings.organizationId })
  }

  async upsertSettings(
    organizationId: string,
    actorId: string,
    input: UpdateWorkspaceSettingsInput,
  ): Promise<WorkspaceSettingsRecord> {
    return this.db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(workspaceSettings)
        .where(eq(workspaceSettings.organizationId, organizationId))
        .for('update')
        .limit(1)

      const existing = existingRows[0] ?? null
      const before = existing
        ? {
            defaultCurrency: existing.defaultCurrency,
            brandColor: existing.brandColor,
            invoicePrefix: existing.invoicePrefix,
            defaultTaxRateBps: existing.defaultTaxRateBps,
          }
        : null

      const nextValues = {
        defaultCurrency:
          input.defaultCurrency ??
          (existing?.defaultCurrency as CurrencyCode | undefined) ??
          WORKSPACE_SETTINGS_DEFAULTS.defaultCurrency,
        brandColor:
          input.brandColor ?? existing?.brandColor ?? WORKSPACE_SETTINGS_DEFAULTS.brandColor,
        invoicePrefix:
          input.invoicePrefix ??
          existing?.invoicePrefix ??
          WORKSPACE_SETTINGS_DEFAULTS.invoicePrefix,
        defaultTaxRateBps:
          input.defaultTaxRateBps ??
          existing?.defaultTaxRateBps ??
          WORKSPACE_SETTINGS_DEFAULTS.defaultTaxRateBps,
      }

      const [saved] = await tx
        .insert(workspaceSettings)
        .values({
          organizationId,
          ...nextValues,
        })
        .onConflictDoUpdate({
          target: workspaceSettings.organizationId,
          set: {
            ...nextValues,
            updatedAt: new Date(),
          },
        })
        .returning()

      if (!saved) {
        throw new Error('Failed to save workspace settings.')
      }

      await tx.insert(auditLog).values({
        organizationId,
        actorId,
        actorType: 'user',
        action: 'workspace.settings_updated',
        entityType: 'workspace_settings',
        entityId: saved.id,
        metadata: {
          before,
          after: nextValues,
        },
      })

      return mapSettingsRow(saved)
    })
  }

  async getBusinessProfile(organizationId: string): Promise<BusinessProfileRecord> {
    const rows = await this.db
      .select()
      .from(workspaceSettings)
      .where(eq(workspaceSettings.organizationId, organizationId))
      .limit(1)
    return mapBusinessProfile(rows[0])
  }

  async upsertBusinessProfile(
    organizationId: string,
    actorId: string,
    input: BusinessProfileInput,
  ): Promise<BusinessProfileRecord> {
    const values = {
      legalName: input.legalName ?? null,
      taxIdLabel: input.taxIdLabel,
      taxId: input.taxId ?? null,
      addressLine1: input.addressLine1 ?? null,
      addressLine2: input.addressLine2 ?? null,
      city: input.city ?? null,
      region: input.region ?? null,
      postalCode: input.postalCode ?? null,
      country: input.country ?? null,
      bankDetails: input.bankDetails ?? null,
      invoiceFooter: input.invoiceFooter ?? null,
      paymentTermsDays: input.paymentTermsDays,
    }
    return this.db.transaction(async (tx) => {
      const beforeRows = await tx
        .select()
        .from(workspaceSettings)
        .where(eq(workspaceSettings.organizationId, organizationId))
        .for('update')
        .limit(1)
      const before = mapBusinessProfile(beforeRows[0])

      const [saved] = await tx
        .insert(workspaceSettings)
        .values({ organizationId, ...values })
        .onConflictDoUpdate({
          target: workspaceSettings.organizationId,
          set: { ...values, updatedAt: new Date() },
        })
        .returning()
      if (!saved) throw new Error('Failed to save business profile.')

      const after = mapBusinessProfile(saved)
      const changedFields = (Object.keys(after) as Array<keyof BusinessProfileRecord>).filter(
        (key) => before[key] !== after[key],
      )

      // Store field names only — never copy bank details, tax IDs, or street addresses into audit_log.
      await tx.insert(auditLog).values({
        organizationId,
        actorId,
        actorType: 'user',
        action: 'workspace.profile_updated',
        entityType: 'workspace_settings',
        entityId: saved.id,
        metadata: { changedFields },
      })
      return after
    })
  }

  async updateOrganizationLogo(
    organizationId: string,
    actorId: string,
    logo: string | null,
    metadata?: UpdateOrganizationLogoMetadata,
  ): Promise<UpdateOrganizationLogoResult> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: organization.id, logo: organization.logo })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .for('update')
        .limit(1)

      if (!existing) {
        throw new Error('Organization not found.')
      }

      const [updated] = await tx
        .update(organization)
        .set({ logo })
        .where(eq(organization.id, organizationId))
        .returning({ logo: organization.logo })

      if (!updated) {
        throw new Error('Failed to update organization logo.')
      }

      await tx.insert(auditLog).values({
        organizationId,
        actorId,
        actorType: 'user',
        action: logo ? 'organization.logo_updated' : 'organization.logo_removed',
        entityType: 'organization',
        entityId: organizationId,
        metadata:
          logo && metadata ? { mimeType: metadata.mimeType, sizeBytes: metadata.sizeBytes } : {},
      })

      return {
        previousLogo: existing.logo ?? null,
        logo: updated.logo ?? null,
      }
    })
  }
}
