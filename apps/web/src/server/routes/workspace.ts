import { randomUUID } from 'node:crypto'
import { BusinessProfileSchema } from '@hex/core/business-profile'
import {
  LOGO_FILENAME_RE,
  MAX_LOGO_BYTES,
  SAFE_ORG_ID_RE,
  buildLocalLogoUrl,
  buildLogoObjectKey,
  extractManagedLogoKeyFromUrl,
  mimeTypeForLogoFilename,
  validateLogoUpload,
} from '@hex/core/logo'
import type { StoragePort } from '@hex/core/ports'
import {
  UpdateWorkspaceSettingsSchema,
  WORKSPACE_SETTINGS_DEFAULTS,
  hasAdminRole,
} from '@hex/core/schemas'
import type { WorkspaceRepository } from '@hex/db'
import type { StorageDriver } from '../services'
import { type ApiHono, errorResponse, parseJsonBody, zodFieldErrors } from './helpers'

async function deletePreviousManagedLogoBestEffort(
  storage: StoragePort,
  driver: StorageDriver,
  organizationId: string,
  previousLogo: string | null,
): Promise<void> {
  if (!previousLogo) return
  const previousKey = extractManagedLogoKeyFromUrl(previousLogo, organizationId, {
    allowRelativeLocal: driver === 'local',
  })
  if (!previousKey) return
  try {
    const deleteTarget = driver === 'vercel-blob' ? previousLogo : previousKey
    await storage.deleteObject(deleteTarget)
  } catch {
    console.error('[hex:logo:cleanup_error]', { organizationId })
  }
}

export function registerPublicLogoRoutes(
  app: ApiHono,
  storagePort: () => StoragePort,
  storageDriver: () => StorageDriver,
) {
  app.get('/public/logos/:orgId/:filename', async (c) => {
    let driver: StorageDriver
    try {
      driver = storageDriver()
    } catch {
      return errorResponse(c, 404, 'NOT_FOUND', 'Logo not found.')
    }
    if (driver !== 'local') {
      return errorResponse(c, 404, 'NOT_FOUND', 'Logo not found.')
    }

    const orgId = c.req.param('orgId')
    const filename = c.req.param('filename')
    if (!SAFE_ORG_ID_RE.test(orgId) || !LOGO_FILENAME_RE.test(filename)) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Logo not found.')
    }

    const mimeType = mimeTypeForLogoFilename(filename)
    if (!mimeType) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Logo not found.')
    }

    const stored = await storagePort().getObject(`orgs/${orgId}/${filename}`)
    if (!stored) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Logo not found.')
    }

    return new Response(Buffer.from(stored.body), {
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    })
  })
}

export function registerWorkspaceRoutes(
  app: ApiHono,
  workspaceRepo: () => WorkspaceRepository,
  storagePort?: () => StoragePort,
  storageDriver?: () => StorageDriver,
) {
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

  app.post('/v1/workspace/logo', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can update the studio logo.',
      )
    }

    if (!storagePort || !storageDriver) {
      return errorResponse(c, 503, 'STORAGE_UNAVAILABLE', 'Logo storage is not configured.')
    }

    const contentType = c.req.header('content-type')?.toLowerCase() ?? ''
    if (!contentType.includes('multipart/form-data')) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Expected multipart/form-data upload.')
    }

    let formData: FormData
    try {
      formData = await c.req.raw.formData()
    } catch {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed multipart form upload.')
    }

    const file = formData.get('file')
    if (!(file instanceof Blob)) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Please choose an image file to upload.')
    }

    if (file.size === 0) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Logo file is empty.')
    }
    if (file.size > MAX_LOGO_BYTES) {
      return errorResponse(c, 413, 'FILE_TOO_LARGE', 'Logo image must be 2 MB or smaller.')
    }

    const bytes = new Uint8Array(await file.arrayBuffer())
    const validation = validateLogoUpload(bytes)
    if (!validation.ok) {
      const status = validation.code === 'FILE_TOO_LARGE' ? 413 : 400
      return errorResponse(c, status, validation.code, validation.message)
    }

    const driver = storageDriver()
    const storage = storagePort()
    const filename = `logo-${randomUUID()}.${validation.ext}`
    const key = buildLogoObjectKey(
      tenant.organizationId,
      filename.slice('logo-'.length, -(validation.ext.length + 1)),
      validation.ext,
    )

    const uploaded = await storage.putObject({
      key,
      body: bytes,
      contentType: validation.mimeType,
    })

    const resolvedUrl =
      uploaded.url ??
      storage.getPublicUrl?.(key) ??
      (driver === 'local' ? buildLocalLogoUrl(tenant.organizationId, filename) : null)

    if (!resolvedUrl) {
      await storage.deleteObject(key).catch(() => {})
      throw new Error('Storage adapter did not return a public URL for uploaded logo.')
    }

    let updated: { previousLogo: string | null; logo: string | null }
    try {
      updated = await workspaceRepo().updateOrganizationLogo(
        tenant.organizationId,
        tenant.userId,
        resolvedUrl,
        { mimeType: validation.mimeType, sizeBytes: validation.sizeBytes },
      )
    } catch (error) {
      await storage.deleteObject(uploaded.url ?? key).catch(() => {})
      throw error
    }

    await deletePreviousManagedLogoBestEffort(
      storage,
      driver,
      tenant.organizationId,
      updated.previousLogo,
    )

    return c.json({ logo: updated.logo })
  })

  app.delete('/v1/workspace/logo', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can remove the studio logo.',
      )
    }

    const updated = await workspaceRepo().updateOrganizationLogo(
      tenant.organizationId,
      tenant.userId,
      null,
    )

    if (storagePort && storageDriver) {
      await deletePreviousManagedLogoBestEffort(
        storagePort(),
        storageDriver(),
        tenant.organizationId,
        updated.previousLogo,
      )
    }

    return c.json({ logo: null })
  })
}
