import { canCreateProject, canWriteWorkspace } from '@hex/core/billing'
import {
  CreateProjectSchema,
  ProjectQuerySchema,
  TransitionProjectStatusSchema,
  UpdateProjectSchema,
} from '@hex/core/projects'
import { hasAdminRole } from '@hex/core/schemas'
import type { BillingRepository, ProjectRepository } from '@hex/db'
import {
  type ApiHono,
  errorResponse,
  parseEmptyJsonBody,
  parseJsonBody,
  parseUuidParam,
  zodFieldErrors,
} from './helpers'

export function registerProjectRoutes(
  app: ApiHono,
  projectRepo: () => ProjectRepository,
  billingRepo?: () => BillingRepository,
) {
  app.get('/v1/projects', async (c) => {
    const tenant = c.get('tenant')
    const parsedQuery = ProjectQuerySchema.safeParse({
      status: c.req.query('status'),
      clientId: c.req.query('clientId'),
      q: c.req.query('q'),
      limit: c.req.query('limit'),
      offset: c.req.query('offset'),
    })

    if (!parsedQuery.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        'Invalid project query parameters.',
        zodFieldErrors(parsedQuery.error),
      )
    }

    const result = await projectRepo().list(tenant.organizationId, parsedQuery.data)
    return c.json(result)
  })

  app.post('/v1/projects', async (c) => {
    const tenant = c.get('tenant')
    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = CreateProjectSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid project details.',
        zodFieldErrors(parsed.error),
      )
    }

    if (billingRepo) {
      const bRepo = billingRepo()
      const billingState =
        c.get('billingState') ?? (await bRepo.getBillingState(tenant.organizationId))
      const { activeProjectCount } = await bRepo.getUsageCounts(tenant.organizationId)
      const now = new Date()
      if (!canCreateProject(billingState, activeProjectCount, now)) {
        if (!canWriteWorkspace(billingState, now)) {
          return errorResponse(
            c,
            402,
            'TRIAL_EXPIRED',
            'Your trial has expired or your subscription is inactive. Upgrade to Studio to create projects.',
          )
        }
        return errorResponse(
          c,
          402,
          'TRIAL_LIMIT_REACHED',
          'Trial workspaces can have up to 5 active projects. Upgrade to Studio for unlimited projects.',
        )
      }
    }

    const created = await projectRepo().create(tenant.organizationId, tenant.userId, parsed.data)
    c.header('Cache-Control', 'no-store')
    return c.json({ project: created }, 201)
  })

  app.get('/v1/projects/:id', async (c) => {
    const tenant = c.get('tenant')
    const parsedId = parseUuidParam(c, 'id', 'project')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const detail = await projectRepo().findDetailById(tenant.organizationId, parsedId.id)
    if (!detail) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Project not found.')
    }

    c.header('Cache-Control', 'no-store')
    return c.json(detail)
  })

  app.patch('/v1/projects/:id', async (c) => {
    const tenant = c.get('tenant')
    const parsedId = parseUuidParam(c, 'id', 'project')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = UpdateProjectSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid project update.',
        zodFieldErrors(parsed.error),
      )
    }

    const updated = await projectRepo().update(
      tenant.organizationId,
      tenant.userId,
      parsedId.id,
      parsed.data,
    )
    if (!updated) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Project not found.')
    }
    c.header('Cache-Control', 'no-store')
    return c.json({ project: updated })
  })

  app.post('/v1/projects/:id/status', async (c) => {
    const tenant = c.get('tenant')
    const parsedId = parseUuidParam(c, 'id', 'project')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const rawBody = await parseJsonBody(c)
    if (!rawBody.ok) {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.')
    }

    const parsed = TransitionProjectStatusSchema.safeParse(rawBody.data)
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid project status transition.',
        zodFieldErrors(parsed.error),
      )
    }

    if (
      (parsed.data.status === 'completed' || parsed.data.status === 'archived') &&
      !hasAdminRole(tenant.roles)
    ) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can complete or archive projects.',
      )
    }

    const updated = await projectRepo().transitionStatus(
      tenant.organizationId,
      tenant.userId,
      parsedId.id,
      parsed.data.status,
    )
    if (!updated) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Project not found.')
    }
    c.header('Cache-Control', 'no-store')
    return c.json({ project: updated })
  })

  app.post('/v1/projects/:id/rotate-portal-token', async (c) => {
    const tenant = c.get('tenant')
    if (!hasAdminRole(tenant.roles)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN_ROLE',
        'Only workspace owners or admins can rotate portal links.',
      )
    }

    const parsedId = parseUuidParam(c, 'id', 'project')
    if (!parsedId.ok) {
      return parsedId.response
    }

    const bodyCheck = await parseEmptyJsonBody(c)
    if (!bodyCheck.ok) {
      return bodyCheck.response
    }

    const rotated = await projectRepo().rotatePortalToken(
      tenant.organizationId,
      tenant.userId,
      parsedId.id,
    )
    if (!rotated) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Project not found.')
    }
    c.header('Cache-Control', 'no-store')
    return c.json(rotated)
  })
}
