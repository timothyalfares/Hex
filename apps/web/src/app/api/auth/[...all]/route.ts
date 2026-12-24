import { getAuth } from '@/server/auth'
import {
  createAuthGetRateLimitResponse,
  createAuthPostRateLimitResponse,
  getRateLimitPort,
} from '@/server/services'
import { toNextJsHandler } from 'better-auth/next-js'

export async function GET(request: Request) {
  const limited = await createAuthGetRateLimitResponse(request, getRateLimitPort())
  if (limited) {
    return limited
  }
  return toNextJsHandler(getAuth()).GET(request)
}

export async function POST(request: Request) {
  const limited = await createAuthPostRateLimitResponse(request, getRateLimitPort())
  if (limited) {
    return limited
  }
  return toNextJsHandler(getAuth()).POST(request)
}
