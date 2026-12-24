import { describe, expect, it } from 'vitest'
import {
  buildChangeOrderSentEmail,
  buildClientActionNotificationEmail,
  buildEmailVerificationEmail,
  buildInvoiceIssuedEmail,
  buildMilestoneReviewEmail,
  buildPasswordResetEmail,
  buildPaymentReceiptEmail,
  buildTeamInvitationEmail,
  escapeHtml,
  sanitizeEmailSubject,
} from '../emails'

describe('@hex/core/emails', () => {
  it('escapes HTML special characters and sanitizes email subjects', () => {
    expect(escapeHtml(`<script>alert("x&y'z")</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&amp;y&#39;z&quot;)&lt;/script&gt;',
    )
    expect(sanitizeEmailSubject('Invoice\r\nBcc: evil@example.com\tNOW')).toBe(
      'Invoice Bcc: evil@example.com NOW',
    )
  })

  it('builds all 5 templates with escaped HTML, sanitized subjects, and safe links', () => {
    const portalUrl = 'https://app.hex.test/p/abc'
    const dashboardUrl = 'https://app.hex.test/dashboard/projects/123'

    const milestone = buildMilestoneReviewEmail({
      workspaceName: 'Hex <b>Studio</b>',
      projectTitle: 'Web\r\nRedesign',
      milestoneTitle: 'Discovery <1>',
      amountMinor: 150_000,
      currency: 'AUD',
      portalUrl,
    })
    expect(milestone.subject).toBe('Ready for review: Discovery <1> (Web Redesign)')
    expect(milestone.html).toContain('Hex &lt;b&gt;Studio&lt;/b&gt;')
    expect(milestone.html).toContain('Discovery &lt;1&gt;')
    expect(milestone.html).toContain(portalUrl)
    expect(milestone.text).toContain('A$1,500.00')

    const creditCo = buildChangeOrderSentEmail({
      workspaceName: 'Hex Studio',
      projectTitle: 'Web Redesign',
      changeOrderTitle: 'Drop blog',
      amountDeltaMinor: -20_000,
      daysDelta: -2,
      currency: 'AUD',
      portalUrl,
    })
    expect(creditCo.subject).toContain('Scope credit awaiting approval')
    expect(creditCo.subject).toContain('-A$200.00')
    expect(creditCo.text).toContain('-2 days')

    const invoice = buildInvoiceIssuedEmail({
      workspaceName: 'Hex Studio',
      projectTitle: 'Web Redesign',
      invoiceNumber: 'INV-0001',
      totalMinor: 550_000,
      currency: 'AUD',
      dueDate: '2026-05-01',
      portalUrl,
    })
    expect(invoice.subject).toContain('INV-0001')
    expect(invoice.html).toContain('Due 2026-05-01')

    const clientUpdate = buildClientActionNotificationEmail({
      workspaceName: 'Hex Studio',
      projectTitle: 'Web Redesign',
      actionLabel: 'Milestone signed off',
      itemTitle: 'Discovery',
      dashboardUrl,
    })
    expect(clientUpdate.subject).toBe('Client update: Milestone signed off — Discovery')
    expect(clientUpdate.html).toContain(dashboardUrl)

    const receipt = buildPaymentReceiptEmail({
      workspaceName: 'Hex Studio',
      projectTitle: 'Web Redesign',
      invoiceNumber: 'INV-0001',
      amountMinor: 550_000,
      currency: 'AUD',
      portalUrl,
    })
    expect(receipt.subject).toBe('Payment receipt: INV-0001 (A$5,500.00)')
    expect(receipt.html).toContain('Payment received')
    expect(receipt.text).toContain('INV-0001')
  })

  it('builds an escaped team invitation email', () => {
    const e = buildTeamInvitationEmail({
      workspaceName: 'Hex <Studio>',
      inviterName: 'Alex\r\nBcc: x',
      role: 'member',
      acceptUrl: 'https://app.hex.test/accept-invite/inv_1',
    })
    expect(e.subject).not.toMatch(/[\r\n]/)
    expect(e.html).toContain('Hex &lt;Studio&gt;')
    expect(e.html).toContain('https://app.hex.test/accept-invite/inv_1')
    expect(e.text).toContain('accept-invite/inv_1')
  })

  it('builds a password reset email with safe URL handling and expiry text', () => {
    const valid = buildPasswordResetEmail({
      resetUrl: 'https://app.hex.test/reset-password?token=tok_1&source=email',
    })
    expect(valid.subject).toBe('Reset your Hex password')
    expect(valid.html).toContain(
      'href="https://app.hex.test/reset-password?token=tok_1&amp;source=email"',
    )
    expect(valid.html).toContain('60 minutes')
    expect(valid.text).toContain('https://app.hex.test/reset-password?token=tok_1&source=email')

    const customExpiry = buildPasswordResetEmail({
      resetUrl: 'https://app.hex.test/reset-password?token=tok_2',
      expiresInMinutes: 15,
    })
    expect(customExpiry.html).toContain('15 minutes')
    expect(customExpiry.text).toContain('15 minutes')

    const unsafe = buildPasswordResetEmail({
      resetUrl: 'javascript:alert(1)',
    })
    expect(unsafe.html).toContain('href="#"')
    expect(unsafe.html).not.toContain('javascript:')
    expect(unsafe.text).not.toContain('javascript:')
    expect(unsafe.text).toContain('Reset password: #')
  })

  it('builds an email verification email with safe URL handling and expiry text', () => {
    const valid = buildEmailVerificationEmail({
      verifyUrl: 'https://app.hex.test/api/auth/verify-email?token=tok_v1&callbackURL=/dashboard',
    })
    expect(valid.subject).toBe('Verify your Hex email address')
    expect(valid.html).toContain(
      'href="https://app.hex.test/api/auth/verify-email?token=tok_v1&amp;callbackURL=/dashboard"',
    )
    expect(valid.html).toContain('24 hours')
    expect(valid.text).toContain(
      'https://app.hex.test/api/auth/verify-email?token=tok_v1&callbackURL=/dashboard',
    )

    const custom = buildEmailVerificationEmail({
      verifyUrl: 'https://app.hex.test/api/auth/verify-email?token=tok_v2',
      expiresInHours: 1,
    })
    expect(custom.html).toContain('1 hour')
    expect(custom.text).toContain('1 hour')

    const unsafe = buildEmailVerificationEmail({
      verifyUrl: 'javascript:alert(1)',
    })
    expect(unsafe.html).toContain('href="#"')
    expect(unsafe.html).not.toContain('javascript:')
    expect(unsafe.text).toContain('Verify email: #')
  })
})
