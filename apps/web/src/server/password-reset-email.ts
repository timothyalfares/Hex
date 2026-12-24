import { buildPasswordResetEmail } from '@hex/core/emails'
import type { EmailPort } from '@hex/core/ports'
import { runNotificationBestEffort } from './services'

export interface PasswordResetEmailData {
  user: { email: string; name?: string | null }
  token: string
}

export const PASSWORD_RESET_TOKEN_EXPIRES_SECONDS = 3600

/**
 * Better Auth `sendResetPassword` handler. Builds the reset link strictly from
 * the server-configured `baseUrl` and `token` (never trusting client hosts).
 * Best-effort with non-PII logging so failures never expose emails or tokens.
 */
export async function sendResetPasswordEmailHook(
  data: PasswordResetEmailData,
  emailPort: EmailPort,
  baseUrl: string,
): Promise<void> {
  await runNotificationBestEffort('auth.password_reset', async () => {
    const resetUrl = `${baseUrl.replace(/\/+$/, '')}/reset-password?token=${encodeURIComponent(data.token)}`
    const template = buildPasswordResetEmail({
      resetUrl,
      expiresInMinutes: Math.round(PASSWORD_RESET_TOKEN_EXPIRES_SECONDS / 60),
    })
    await emailPort.sendEmail({ to: data.user.email, ...template })
  })
}
