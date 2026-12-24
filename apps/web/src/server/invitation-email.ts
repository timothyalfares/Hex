import { buildTeamInvitationEmail } from '@hex/core/emails'
import type { EmailPort } from '@hex/core/ports'
import { runNotificationBestEffort } from './services'

export interface InvitationEmailData {
  id: string
  role: string
  email: string
  organization: { name: string }
  inviter: { user: { name?: string | null; email: string } }
}

/**
 * Better Auth `sendInvitationEmail` handler. Best-effort: a send failure never
 * rolls back the invitation (the UI offers Resend). Logs carry no PII.
 */
export async function sendInvitationEmailHook(
  data: InvitationEmailData,
  emailPort: EmailPort,
  baseUrl: string,
): Promise<void> {
  await runNotificationBestEffort('team.invitation', async () => {
    const acceptUrl = `${baseUrl.replace(/\/+$/, '')}/accept-invite/${encodeURIComponent(data.id)}`
    const template = buildTeamInvitationEmail({
      workspaceName: data.organization.name,
      inviterName: data.inviter.user.name?.trim() || data.inviter.user.email,
      role: data.role,
      acceptUrl,
    })
    await emailPort.sendEmail({ to: data.email, ...template })
  })
}
