import type { CurrencyCode } from '@hex/core/money'
import {
  type UpdateWorkspaceSettingsInput,
  WORKSPACE_SETTINGS_DEFAULTS,
  parseRoleList,
} from '@hex/core/schemas'
import { and, asc, eq } from 'drizzle-orm'
import type { Database } from '../client'
import { auditLog, member, organization, workspaceSettings } from '../schema'
import type { MembershipWithOrg, WorkspaceRepository, WorkspaceSettingsRecord } from './types'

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
}
