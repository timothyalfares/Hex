import type { EmailPort } from '@hex/core/ports'
import { describe, expect, it, vi } from 'vitest'
import { type VerificationEmailData, sendVerificationEmailHook } from '../email-verification-email'

const DATA: VerificationEmailData = {
  user: { email: 'alex@studio.test', name: 'Alex' },
  token: 'tok/verify+123=',
  url: 'https://evil.example/hijack',
}

describe('sendVerificationEmailHook', () => {
  it('builds the verification link strictly from server baseUrl and encoded token', async () => {
    const sendEmail = vi.fn().mockResolvedValue({ messageId: 'msg_v1' })
    const port: EmailPort = { sendEmail }
    await sendVerificationEmailHook(DATA, port, 'https://app.hex.test///')

    expect(sendEmail).toHaveBeenCalledTimes(1)
    const arg = sendEmail.mock.calls[0]?.[0]
    expect(arg.to).toBe('alex@studio.test')
    expect(arg.subject).toBe('Verify your Hex email address')
    expect(arg.text).toContain(
      'https://app.hex.test/api/auth/verify-email?token=tok%2Fverify%2B123%3D&callbackURL=%2Fdashboard',
    )
    expect(arg.text).not.toContain('evil.example')
    expect(arg.html).not.toContain('evil.example')
    expect(arg.text).toContain('24 hours')
  })

  it('swallows send failures without logging email addresses or verification tokens', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const port: EmailPort = {
      sendEmail: vi.fn().mockRejectedValue(new Error('smtp down for alex@studio.test')),
    }
    await expect(
      sendVerificationEmailHook(DATA, port, 'http://localhost:3000'),
    ).resolves.toBeUndefined()

    const logged = JSON.stringify(err.mock.calls)
    expect(logged).toContain('auth.email_verification')
    expect(logged).not.toContain('alex@studio.test')
    expect(logged).not.toContain(DATA.token)
    expect(logged).not.toContain(encodeURIComponent(DATA.token))
    err.mockRestore()
  })
})
