import { type ApiErrorBody, type ApiErrorCode, UuidParamSchema } from '@hex/core/schemas'
import type { Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { z } from 'zod'
import type { TenantContext } from '../session'

export type AppVariables = {
  tenant: TenantContext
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

export async function parseJsonBody(
  c: Context,
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const data: unknown = await c.req.json()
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
