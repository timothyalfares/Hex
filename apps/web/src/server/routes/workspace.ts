import { BusinessProfileSchema } from '@hex/core/business-profile'
import {
  UpdateWorkspaceSettingsSchema,
  WORKSPACE_SETTINGS_DEFAULTS,
  hasAdminRole,
} from '@hex/core/schemas'
import type { WorkspaceRepository } from '@hex/db'
import { type ApiHono, errorResponse, parseJsonBody, zodFieldErrors } from './helpers'

export function registerWorkspaceRoutes(app: ApiHono, workspaceRepo: () => WorkspaceRepository) {
  app.get('/v1/workspace', async (c) => {
    const tenant = c.get('tenant')
    const settingsRow = await workspaceRepo().getSettings(tenant.organizationId)
    const settings = settingsRow ?? {
      id: null,
      organizationId: tenant.organizationId,
      ...WORKSPACE_SETTINGS_DEFAULTS,
      createdAt: null,
      updatedAt: null,
    }

    return c.json({
      organization: {
        id: tenant.organization.id,
        name: tenant.organization.name,
        slug: tenant.organization.slug,
        logo: tenant.organization.logo,
        createdAt: tenant.organization.createdAt,
      },
      settings,
      roles: tenant.roles,
    })
  })

  app.patch('/v1/workspace/settings', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can update settings.',
      )
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = UpdateWorkspaceSettingsSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid workspace settings.',
        zodFieldErrors(parsed.error),
      )
    }

    const settings = await workspaceRepo().upsertSettings(
      tenant.organizationId,
      tenant.userId,
      parsed.data,
    )
    return c.json({ settings })
  })

  app.get('/v1/workspace/business-profile', async (c) => {
    const tenant = c.get('tenant')
    const profile = await workspaceRepo().getBusinessProfile(tenant.organizationId)
    return c.json({ profile })
  })

  app.patch('/v1/workspace/business-profile', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can update the business profile.',
      )
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = BusinessProfileSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid business profile.',
        zodFieldErrors(parsed.error),
      )
    }

    const profile = await workspaceRepo().upsertBusinessProfile(
      tenant.organizationId,
      tenant.userId,
      parsed.data,
    )
    return c.json({ profile })
  })
}
