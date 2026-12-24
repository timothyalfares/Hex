import { buildEmailVerificationEmail } from '@hex/core/emails'
import type { EmailPort } from '@hex/core/ports'
import { runNotificationBestEffort } from './services'

export interface VerificationEmailData {
  user: { email: string; name?: string | null }
  token: string
  url?: string
}

export const EMAIL_VERIFICATION_TOKEN_EXPIRES_SECONDS = 86_400

/**
 * Better Auth `emailVerification.sendVerificationEmail` handler.
 * Builds the verification link strictly from the server-configured `baseUrl`
 * and token (never trusting client Host headers or callback URLs).
 * Best-effort with non-PII logging so failures never expose emails or tokens.
 */
export async function sendVerificationEmailHook(
  data: VerificationEmailData,
  emailPort: EmailPort,
  baseUrl: string,
): Promise<void> {
  await runNotificationBestEffort('auth.email_verification', async () => {
    const cleanBase = baseUrl.replace(/\/+$/, '')
    const verifyUrl = `${cleanBase}/api/auth/verify-email?token=${encodeURIComponent(data.token)}&callbackURL=${encodeURIComponent('/dashboard')}`
    const template = buildEmailVerificationEmail({
      verifyUrl,
      expiresInHours: Math.round(EMAIL_VERIFICATION_TOKEN_EXPIRES_SECONDS / 3600),
    })
    await emailPort.sendEmail({ to: data.user.email, ...template })
  })
}
