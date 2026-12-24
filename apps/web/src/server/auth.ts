import { canWriteWorkspace } from '@hex/core/billing'
import { validateOrgSlug } from '@hex/core/schemas'
import { DrizzleBillingRepository, DrizzleWorkspaceRepository, schema } from '@hex/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { nextCookies } from 'better-auth/next-js'
import { organization } from 'better-auth/plugins'
import { getDb } from './db'
import {
  EMAIL_VERIFICATION_TOKEN_EXPIRES_SECONDS,
  sendVerificationEmailHook,
} from './email-verification-email'
import { sendInvitationEmailHook } from './invitation-email'
import { guardCreateOrganization } from './org-guard'
import {
  PASSWORD_RESET_TOKEN_EXPIRES_SECONDS,
  sendResetPasswordEmailHook,
} from './password-reset-email'
import { getEmailPort, getRateLimitPort } from './services'

export function getTrustedOrigins(): string[] {
  const origins = new Set<string>()
  const candidates = [process.env.BETTER_AUTH_URL, process.env.NEXT_PUBLIC_APP_URL]
  for (const raw of candidates) {
    if (!raw) continue
    try {
      origins.add(new URL(raw).origin)
    } catch {
      // Ignore malformed env values
    }
  }
  if (origins.size === 0) {
    origins.add('http://localhost:3000')
  }
  return Array.from(origins)
}

function teamApiOnly() {
  return new APIError('FORBIDDEN', {
    message: 'Team changes must be made through the Hex team API.',
  })
}

function validateLogoUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined
  if (raw === null || raw === '') return null
  if (typeof raw !== 'string' || raw.length > 2048) {
    throw new APIError('BAD_REQUEST', {
      message: 'Workspace logo URL must be a valid HTTPS URL.',
    })
  }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new APIError('BAD_REQUEST', {
      message: 'Workspace logo URL must be a valid HTTPS URL.',
    })
  }
  const allowHttp = process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:'
  if (parsed.protocol !== 'https:' && !allowHttp) {
    throw new APIError('BAD_REQUEST', {
      message: 'Workspace logo URL must use HTTPS.',
    })
  }
  return parsed.toString()
}

function buildAuth() {
  const secret = process.env.BETTER_AUTH_SECRET
  if (process.env.NODE_ENV === 'production' && !secret) {
    throw new Error('BETTER_AUTH_SECRET is required in production.')
  }

  const db = getDb()
  const workspaceRepo = new DrizzleWorkspaceRepository(db)
  const billingRepo = new DrizzleBillingRepository(db)

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
    }),
    secret,
    baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
    trustedOrigins: getTrustedOrigins(),
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/organization/leave') {
          throw teamApiOnly()
        }
      }),
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: EMAIL_VERIFICATION_TOKEN_EXPIRES_SECONDS,
      sendVerificationEmail: async (data) => {
        await sendVerificationEmailHook(
          data,
          getEmailPort(),
          process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
        )
      },
    },
    emailAndPassword: {
      enabled: true,
      resetPasswordTokenExpiresIn: PASSWORD_RESET_TOKEN_EXPIRES_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async (data) => {
        await sendResetPasswordEmailHook(
          data,
          getEmailPort(),
          process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
        )
      },
    },
    plugins: [
      organization({
        // Disable hard org deletion to protect immutable audit_log/ledger_entry invariants
        // and prevent dangling activeOrganizationId references across other members' sessions.
        disableOrganizationDeletion: true,
        requireEmailVerificationOnInvitation: true,
        sendInvitationEmail: async (data) => {
          await sendInvitationEmailHook(
            data,
            getEmailPort(),
            process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
          )
        },
        organizationHooks: {
          // Team mutations must go through /api/v1/team (role guards, last-owner lock,
          // audit_log, rate limit). Block Better Auth's direct endpoints; the repository
          // writes to the DB directly and does not trigger these hooks.
          beforeCreateInvitation: async () => {
            throw teamApiOnly()
          },
          beforeCancelInvitation: async () => {
            throw teamApiOnly()
          },
          beforeUpdateMemberRole: async () => {
            throw teamApiOnly()
          },
          beforeRemoveMember: async () => {
            throw teamApiOnly()
          },
          beforeCreateOrganization: async ({ organization: orgInput, user }) => {
            return guardCreateOrganization({
              organization: orgInput,
              user,
              workspaceRepo,
              rateLimitPort: getRateLimitPort(),
            })
          },
          beforeUpdateOrganization: async ({ organization: orgInput, member }) => {
            const billingState = await billingRepo.getBillingState(member.organizationId)
            if (!canWriteWorkspace(billingState, new Date())) {
              throw new APIError('PAYMENT_REQUIRED', {
                message:
                  'Your trial has expired or your subscription is inactive. Upgrade to Studio to update workspace details.',
              })
            }

            const nextData: Record<string, unknown> = { ...orgInput }
            if (orgInput.slug !== undefined) {
              if (typeof orgInput.slug !== 'string') {
                throw new APIError('BAD_REQUEST', {
                  message: 'Workspace URL slug must be a string.',
                })
              }
              const result = validateOrgSlug(orgInput.slug)
              if (!result.valid) {
                throw new APIError('BAD_REQUEST', {
                  message: result.reason,
                })
              }
              nextData.slug = result.slug
            }

            if (orgInput.logo !== undefined) {
              nextData.logo = validateLogoUrl(orgInput.logo)
            }

            if (orgInput.metadata !== undefined) {
              if (
                orgInput.metadata !== null &&
                (typeof orgInput.metadata !== 'object' ||
                  Array.isArray(orgInput.metadata) ||
                  JSON.stringify(orgInput.metadata).length > 2048)
              ) {
                throw new APIError('BAD_REQUEST', {
                  message: 'Workspace metadata must be an object under 2 KB.',
                })
              }
            }

            return { data: nextData }
          },
          afterUpdateOrganization: async ({ organization: updatedOrg, user, member }) => {
            if (!updatedOrg) return
            await db.insert(schema.auditLog).values({
              organizationId: member.organizationId,
              actorId: user.id,
              actorType: 'user',
              action: 'organization.updated',
              entityType: 'organization',
              entityId: updatedOrg.id,
              metadata: { hasLogo: Boolean(updatedOrg.logo) },
            })
          },
          afterAcceptInvitation: async ({ invitation, member, user, organization: org }) => {
            await db.insert(schema.auditLog).values({
              organizationId: org.id,
              actorId: user.id,
              actorType: 'user',
              action: 'team.invitation_accepted',
              entityType: 'invitation',
              entityId: invitation.id,
              metadata: { role: member.role },
            })
          },
          afterCreateOrganization: async ({ organization: createdOrg }) => {
            await workspaceRepo.seedDefaultSettings(createdOrg.id)
          },
        },
      }),
      // Must be the final plugin for Next.js App Router cookie integration.
      nextCookies(),
    ],
  })
}

let cachedAuth: ReturnType<typeof buildAuth> | null = null

/**
 * Lazy Better Auth factory so builds and unit tests do not require a live DB connection.
 */
export function getAuth() {
  if (!cachedAuth) {
    cachedAuth = buildAuth()
  }
  return cachedAuth
}
