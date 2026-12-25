import type { BillingState } from '@hex/core/billing'
import { type ApiErrorBody, type ApiErrorCode, UuidParamSchema } from '@hex/core/schemas'
import type { Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { z } from 'zod'
import type { TenantContext } from '../session'

export type AppVariables = {
  tenant: TenantContext
  billingState?: BillingState
  requestId: string
}

export type ApiHono = Hono<{ Variables: AppVariables }>

export function errorResponse(
  c: Context,
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string,
  fieldErrors?: Record<string, string[] | undefined>,
) {
  const body: ApiErrorBody = {
    error: {
      code,
      message,
      ...(fieldErrors ? { fieldErrors } : {}),
    },
  }
  return c.json(body, status)
}

export function zodFieldErrors(error: z.ZodError): Record<string, string[] | undefined> {
  return error.flatten().fieldErrors
}

export const JSON_CONTENT_TYPE_RE = /^application\/json(?:\s*;|$)/i

export async function readBoundedBodyText(
  c: Context,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; reason: 'too_large' | 'read_error' }> {
  const contentLength = c.req.header('content-length')
  if (contentLength !== undefined) {
    const parsedLength = Number(contentLength)
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return { ok: false, reason: 'too_large' }
    }
  }

  const body = c.req.raw.body
  if (!body) {
    return { ok: true, text: '' }
  }

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, reason: 'too_large' }
      }
      chunks.push(value)
    }
  } catch {
    return { ok: false, reason: 'read_error' }
  }

  const combined = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, text: new TextDecoder().decode(combined) }
}

/**
 * Ensures an endpoint that accepts no request fields receives either an empty body
 * or an empty JSON object `{}` with `application/json` `Content-Type`, bounded to `maxBytes`.
 */
export async function parseEmptyJsonBody(
  c: Context,
  maxBytes = 1024,
): Promise<{ ok: true } | { ok: false; response: Response }> {
  const readResult = await readBoundedBodyText(c, maxBytes)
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

  const trimmed = readResult.text.trim()
  if (trimmed.length === 0) {
    return { ok: true }
  }

  const contentType = c.req.header('content-type') ?? ''
  if (!JSON_CONTENT_TYPE_RE.test(contentType)) {
    return {
      ok: false,
      response: errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        'Content-Type must be application/json when sending a request body.',
      ),
    }
  }

  let data: unknown
  try {
    data = JSON.parse(trimmed)
  } catch {
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', 'Malformed JSON request body.'),
    }
  }

  if (
    typeof data !== 'object' ||
    data === null ||
    Array.isArray(data) ||
    Object.keys(data).length > 0
  ) {
    return {
      ok: false,
      response: errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        'This endpoint does not accept request body fields.',
      ),
    }
  }

  return { ok: true }
}

export async function parseJsonBody(
  c: Context,
  maxBytes = 64 * 1024,
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  const readResult = await readBoundedBodyText(c, maxBytes)
  if (!readResult.ok) {
    return { ok: false }
  }
  try {
    const data: unknown = JSON.parse(readResult.text)
    return { ok: true, data }
  } catch {
    return { ok: false }
  }
}

export function parseUuidParam(
  c: Context,
  name: string,
  label: string,
): { ok: true; id: string } | { ok: false; response: Response } {
  const parsed = UuidParamSchema.safeParse(c.req.param(name))
  if (!parsed.success) {
    return {
      ok: false,
      response: errorResponse(c, 400, 'VALIDATION_ERROR', `Invalid ${label} ID format.`),
    }
  }
  return { ok: true, id: parsed.data }
}

/** Returns a `403 EMAIL_NOT_VERIFIED` response when the signed-in user has not verified their email. */
export function requireVerifiedEmailResponse(c: Context, tenant: TenantContext): Response | null {
  if (tenant.userEmailVerified) {
    return null
  }
  return errorResponse(
    c,
    403,
    'EMAIL_NOT_VERIFIED',
    'Verify your email address before sending outbound emails.',
  )
}
