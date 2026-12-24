import type { EmailPort } from '@hex/core/ports'
import { describe, expect, it, vi } from 'vitest'
import { type PasswordResetEmailData, sendResetPasswordEmailHook } from '../password-reset-email'

const DATA: PasswordResetEmailData = {
  user: { email: 'alex@studio.test', name: 'Alex' },
  token: 'tok/reset+123=',
}

describe('sendResetPasswordEmailHook', () => {
  it('sends a reset email built from server baseUrl and encoded token', async () => {
    const sendEmail = vi.fn().mockResolvedValue({ messageId: 'msg_1' })
    const port: EmailPort = { sendEmail }
    await sendResetPasswordEmailHook(DATA, port, 'https://app.hex.test///')

    expect(sendEmail).toHaveBeenCalledTimes(1)
    const arg = sendEmail.mock.calls[0]?.[0]
    expect(arg.to).toBe('alex@studio.test')
    expect(arg.subject).toBe('Reset your Hex password')
    expect(arg.text).toContain('https://app.hex.test/reset-password?token=tok%2Freset%2B123%3D')
    expect(arg.html).toContain(
      'href="https://app.hex.test/reset-password?token=tok%2Freset%2B123%3D"',
    )
    expect(arg.text).toContain('60 minutes')
  })

  it('swallows send failures without logging email addresses or reset tokens', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const port: EmailPort = {
      sendEmail: vi.fn().mockRejectedValue(new Error('smtp down for alex@studio.test')),
    }
    await expect(
      sendResetPasswordEmailHook(DATA, port, 'http://localhost:3000'),
    ).resolves.toBeUndefined()

    const logged = JSON.stringify(err.mock.calls)
    expect(logged).toContain('auth.password_reset')
    expect(logged).not.toContain('alex@studio.test')
    expect(logged).not.toContain(DATA.token)
    expect(logged).not.toContain(encodeURIComponent(DATA.token))
    err.mockRestore()
  })
})
