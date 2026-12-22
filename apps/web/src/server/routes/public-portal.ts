import {
  PORTAL_TOKEN_REGEX,
  PublicRequestChangesSchema,
  PublicSignOffSchema,
} from '@hex/core/projects'
import type { PortalRepository } from '@hex/db'
import type { Context } from 'hono'
import type { z } from 'zod'
import {
  type ApiHono,
  JSON_CONTENT_TYPE_RE,
  errorResponse,
  parseUuidParam,
  readBoundedBodyText,
  zodFieldErrors,
} from './helpers'

export const PORTAL_SECURITY_HEADERS = [
  ['Referrer-Policy', 'no-referrer'],
  ['Cache-Control', 'no-store'],
  ['X-Robots-Tag', 'noindex, nofollow, noarchive'],
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
  ['Content-Security-Policy', "frame-ancestors 'none'"],
] as const

export const PORTAL_MAX_BODY_BYTES = 16 * 1024

export function applyPortalSecurityHeaders(c: Context): void {
  for (const [name, value] of PORTAL_SECURITY_HEADERS) {
    c.header(name, value)
  }
}

type ParsedPortalMutation<T> =
  | { ok: true; token: string; milestoneId: string; data: T }
  | { ok: false; response: Response }

/**
 * Enforces the strict Spec 002 §5 guard order for unauthenticated portal POST mutations:
 * 1. Sec-Fetch-Site / Origin strict allowlist (403)
 * 2. Content-Type: application/json (400)
 * 3. Bounded body size <= 16 KB (413 / 400)
 * 4. Portal token format (404)
 * 5. Milestone UUID format (400)
 * 6. JSON parse + strict Zod schema (400)
 */
async function parsePortalMutationRequest<T>(
  c: Context,
  trustedOrigins: string[],
  schema: z.ZodType<T>,
  fallbackMessage: string,
): Promise<ParsedPortalMutation<T>> {
  const secFetchSite = c.req.header('sec-fetch-site')?.trim().toLowerCase()
  const originHeader = c.req.header('origin')?.trim()
  if (
    secFetchSite === 'cross-site' ||
    !originHeader ||
    originHeader === 'null' ||
    !trustedOrigins.includes(originHeader)
  ) {
    return {
      ok: false,
      response: errorResponse(
        c,
        403,
        'CSRF_FORBIDDEN',
        'Cross-origin portal requests are not allowed.',
      ),
    }
  }

  const contentType = c.req.header('content-type') ?? ''
  if (!JSON_CONTENT_TYPE_RE.test(contentType)) {
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', 'Content-Type must be application/json.'),
    }
  }

  const readResult = await readBoundedBodyText(c, PORTAL_MAX_BODY_BYTES)
  if (!readResult.ok) {
    if (readResult.reason === 'too_large') {
      return {
        ok: false,
        response: errorResponse(c, 413, 'VALIDATION_ERROR', 'Request body is too large.'),
      }
    }
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', 'Failed to read request body.'),
    }
  }

  const token = c.req.param('token') ?? ''
  if (!PORTAL_TOKEN_REGEX.test(token)) {
    return {
      ok: false,
      response: errorResponse(c, 404, 'NOT_FOUND', 'Client portal link not found.'),
    }
  }

  const parsedMilestoneId = parseUuidParam(c, 'milestoneId', 'milestone')
  if (!parsedMilestoneId.ok) {
    return { ok: false, response: parsedMilestoneId.response }
  }

  let rawData: unknown
  try {
    rawData = JSON.parse(readResult.text)
  } catch {
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.'),
    }
  }

  const parsed = schema.safeParse(rawData)
  if (!parsed.success) {
    return {
      ok: false,
      response: errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? fallbackMessage,
        zodFieldErrors(parsed.error),
      ),
    }
  }

  return { ok: true, token, milestoneId: parsedMilestoneId.id, data: parsed.data }
}

export function registerPublicPortalRoutes(
  app: ApiHono,
  portalRepo: () => PortalRepository,
  trustedOrigins: string[],
) {
  app.use('/public/portal/*', async (c, next) => {
    applyPortalSecurityHeaders(c)
    return next()
  })

  app.get('/public/portal/:token', async (c) => {
    const token = c.req.param('token')
    if (!PORTAL_TOKEN_REGEX.test(token)) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Client portal link not found.')
    }

    const portal = await portalRepo().getByToken(token)
    if (!portal) {
      return errorResponse(c, 404, 'NOT_FOUND', 'Client portal link not found.')
    }

    return c.json(portal)
  })

  app.post('/public/portal/:token/milestones/:milestoneId/sign-off', async (c) => {
    const parsed = await parsePortalMutationRequest(
      c,
      trustedOrigins,
      PublicSignOffSchema,
      'Invalid sign-off details.',
    )
    if (!parsed.ok) {
      return parsed.response
    }

    const milestone = await portalRepo().signOffMilestone(
      parsed.token,
      parsed.milestoneId,
      parsed.data,
    )
    return c.json({ milestone })
  })

  app.post('/public/portal/:token/milestones/:milestoneId/request-changes', async (c) => {
    const parsed = await parsePortalMutationRequest(
      c,
      trustedOrigins,
      PublicRequestChangesSchema,
      'Invalid change request details.',
    )
    if (!parsed.ok) {
      return parsed.response
    }

    const milestone = await portalRepo().requestMilestoneChanges(
      parsed.token,
      parsed.milestoneId,
      parsed.data,
    )
    return c.json({ milestone })
  })
}
