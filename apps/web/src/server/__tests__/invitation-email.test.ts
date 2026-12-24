import type { EmailPort } from '@hex/core/ports'
import { describe, expect, it, vi } from 'vitest'
import { type InvitationEmailData, sendInvitationEmailHook } from '../invitation-email'

const DATA: InvitationEmailData = {
  id: 'inv_123',
  role: 'admin',
  email: 'new@studio.test',
  organization: { name: 'Hex <Studio>' },
  inviter: { user: { name: 'Alex', email: 'alex@studio.test' } },
}

describe('sendInvitationEmailHook', () => {
  it('sends an escaped email with the accept link', async () => {
    const sendEmail = vi.fn().mockResolvedValue({ id: 'x' })
    const port: EmailPort = { sendEmail }
    await sendInvitationEmailHook(DATA, port, 'https://app.hex.test/')
    const arg = sendEmail.mock.calls[0]?.[0]
    expect(arg.to).toBe('new@studio.test')
    expect(arg.text).toContain('https://app.hex.test/accept-invite/inv_123')
    expect(arg.html).toContain('Hex &lt;Studio&gt;')
    expect(arg.html).not.toContain('<Studio>')
  })

  it('swallows send failures without logging the recipient', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const port: EmailPort = { sendEmail: vi.fn().mockRejectedValue(new Error('smtp down')) }
    await expect(
      sendInvitationEmailHook(DATA, port, 'http://localhost:3000'),
    ).resolves.toBeUndefined()
    expect(JSON.stringify(err.mock.calls)).not.toContain('new@studio.test')
    err.mockRestore()
  })
})
