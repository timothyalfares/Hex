import { type CurrencyCode, formatMoney, money } from './money'

export interface EmailTemplateOutput {
  subject: string
  html: string
  text: string
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

export function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch)
}

/**
 * Strips ASCII control characters (including `\r` and `\n`) from email subjects
 * to prevent header injection. Uses a char-code loop for Biome compliance.
 */
export function sanitizeEmailSubject(raw: string): string {
  let result = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    if (code >= 0x20 && code !== 0x7f) {
      result += raw[i]
    } else if (code === 0x0a || code === 0x0d || code === 0x09) {
      result += ' '
    }
  }
  return result.replace(/\s+/g, ' ').trim()
}

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim())
}

function safeHref(url: string): string {
  const trimmed = url.trim()
  if (isSafeHttpUrl(trimmed)) {
    return escapeHtml(trimmed)
  }
  return '#'
}

function formatSignedAmount(amountMinor: number, currency: CurrencyCode): string {
  if (amountMinor === 0) return formatMoney(money(0, currency))
  const abs = formatMoney(money(Math.abs(amountMinor), currency))
  return amountMinor > 0 ? `+${abs}` : `-${abs}`
}

function wrapLayout(params: {
  workspaceName: string
  heading: string
  bodyHtml: string
  ctaLabel: string
  ctaUrl: string
}): string {
  const workspace = escapeHtml(params.workspaceName)
  const heading = escapeHtml(params.heading)
  const ctaLabel = escapeHtml(params.ctaLabel)
  const href = safeHref(params.ctaUrl)

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f3f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#191c1d;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e1e2e4;border-radius:12px;overflow:hidden;">
      <div style="background:#003441;color:#ffffff;padding:20px 24px;">
        <div style="font-size:16px;font-weight:700;">${workspace}</div>
      </div>
      <div style="padding:24px;">
        <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#191c1d;">${heading}</h1>
        ${params.bodyHtml}
        <div style="margin-top:24px;">
          <a href="${href}" style="display:inline-block;background:#003441;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:8px;">${ctaLabel}</a>
        </div>
      </div>
      <div style="padding:14px 24px;background:#f9f9fa;border-top:1px solid #e1e2e4;font-size:12px;color:#40484b;">
        Sent securely via Hex
      </div>
    </div>
  </body>
</html>`
}

export function buildMilestoneReviewEmail(input: {
  workspaceName: string
  projectTitle: string
  milestoneTitle: string
  amountMinor: number
  currency: CurrencyCode
  portalUrl: string
}): EmailTemplateOutput {
  const formatted = formatMoney(money(input.amountMinor, input.currency))
  const subject = sanitizeEmailSubject(
    `Ready for review: ${input.milestoneTitle} (${input.projectTitle})`,
  )
  const html = wrapLayout({
    workspaceName: input.workspaceName,
    heading: 'Milestone ready for your review',
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      <strong>${escapeHtml(input.workspaceName)}</strong> marked deliverable
      <strong>${escapeHtml(input.milestoneTitle)}</strong> (${escapeHtml(formatted)})
      on <strong>${escapeHtml(input.projectTitle)}</strong> as ready for review.
    </p>`,
    ctaLabel: 'Review & sign off',
    ctaUrl: input.portalUrl,
  })
  const text = `${input.workspaceName} marked "${input.milestoneTitle}" (${formatted}) on "${input.projectTitle}" as ready for review.\n\nReview & sign off: ${input.portalUrl}`
  return { subject, html, text }
}

export function buildChangeOrderSentEmail(input: {
  workspaceName: string
  projectTitle: string
  changeOrderTitle: string
  amountDeltaMinor: number
  daysDelta: number
  currency: CurrencyCode
  portalUrl: string
}): EmailTemplateOutput {
  const amount = formatSignedAmount(input.amountDeltaMinor, input.currency)
  const timeline =
    input.daysDelta === 0
      ? 'No schedule change'
      : `${input.daysDelta > 0 ? '+' : '-'}${Math.abs(input.daysDelta)} ${Math.abs(input.daysDelta) === 1 ? 'day' : 'days'}`
  const label = input.amountDeltaMinor < 0 ? 'Scope credit' : 'Change order'
  const subject = sanitizeEmailSubject(
    `${label} awaiting approval: ${input.changeOrderTitle} (${amount})`,
  )
  const html = wrapLayout({
    workspaceName: input.workspaceName,
    heading: `${label} awaiting your approval`,
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      <strong>${escapeHtml(input.workspaceName)}</strong> shared
      <strong>${escapeHtml(input.changeOrderTitle)}</strong> on
      <strong>${escapeHtml(input.projectTitle)}</strong>.
    </p>
    <p style="margin:0;font-size:14px;color:#191c1d;">
      <strong>Price impact:</strong> ${escapeHtml(amount)} &middot; <strong>Timeline:</strong> ${escapeHtml(timeline)}
    </p>`,
    ctaLabel: 'Review change order',
    ctaUrl: input.portalUrl,
  })
  const text = `${input.workspaceName} shared ${label.toLowerCase()} "${input.changeOrderTitle}" on "${input.projectTitle}".\nPrice impact: ${amount}\nTimeline: ${timeline}\n\nReview: ${input.portalUrl}`
  return { subject, html, text }
}

export function buildInvoiceIssuedEmail(input: {
  workspaceName: string
  projectTitle: string
  invoiceNumber: string
  totalMinor: number
  currency: CurrencyCode
  dueDate?: string | null
  portalUrl: string
}): EmailTemplateOutput {
  const total = formatMoney(money(input.totalMinor, input.currency))
  const dueText = input.dueDate ? `Due ${input.dueDate}` : 'Due upon receipt'
  const subject = sanitizeEmailSubject(
    `Invoice ${input.invoiceNumber} from ${input.workspaceName} (${total})`,
  )
  const html = wrapLayout({
    workspaceName: input.workspaceName,
    heading: `Invoice ${input.invoiceNumber}`,
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      A new invoice for <strong>${escapeHtml(input.projectTitle)}</strong> has been issued.
    </p>
    <p style="margin:0;font-size:14px;color:#191c1d;">
      <strong>Total:</strong> ${escapeHtml(total)} &middot; ${escapeHtml(dueText)}
    </p>`,
    ctaLabel: 'View & pay invoice',
    ctaUrl: input.portalUrl,
  })
  const text = `Invoice ${input.invoiceNumber} for "${input.projectTitle}" has been issued by ${input.workspaceName}.\nTotal: ${total}\n${dueText}\n\nView & pay: ${input.portalUrl}`
  return { subject, html, text }
}

export function buildClientActionNotificationEmail(input: {
  workspaceName: string
  projectTitle: string
  actionLabel: string
  itemTitle: string
  dashboardUrl: string
}): EmailTemplateOutput {
  const subject = sanitizeEmailSubject(`Client update: ${input.actionLabel} — ${input.itemTitle}`)
  const html = wrapLayout({
    workspaceName: input.workspaceName,
    heading: input.actionLabel,
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      Your client updated <strong>${escapeHtml(input.itemTitle)}</strong> on
      <strong>${escapeHtml(input.projectTitle)}</strong>.
    </p>`,
    ctaLabel: 'Open project',
    ctaUrl: input.dashboardUrl,
  })
  const text = `Client update on "${input.projectTitle}": ${input.actionLabel} — "${input.itemTitle}".\n\nOpen project: ${input.dashboardUrl}`
  return { subject, html, text }
}

export function buildPaymentReceiptEmail(input: {
  workspaceName: string
  projectTitle: string
  invoiceNumber: string
  amountMinor: number
  currency: CurrencyCode
  portalUrl: string
}): EmailTemplateOutput {
  const amount = formatMoney(money(input.amountMinor, input.currency))
  const subject = sanitizeEmailSubject(`Payment receipt: ${input.invoiceNumber} (${amount})`)
  const html = wrapLayout({
    workspaceName: input.workspaceName,
    heading: 'Payment received',
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      Thank you — we recorded your payment of <strong>${escapeHtml(amount)}</strong> for
      invoice <strong>${escapeHtml(input.invoiceNumber)}</strong>
      (${escapeHtml(input.projectTitle)}).
    </p>`,
    ctaLabel: 'View client portal',
    ctaUrl: input.portalUrl,
  })
  const text = `Thank you — payment of ${amount} received for invoice ${input.invoiceNumber} (${input.projectTitle}) from ${input.workspaceName}.\n\nView portal: ${input.portalUrl}`
  return { subject, html, text }
}

export function buildTeamInvitationEmail(input: {
  workspaceName: string
  inviterName: string
  role: string
  acceptUrl: string
}): EmailTemplateOutput {
  const subject = sanitizeEmailSubject(
    `${input.inviterName} invited you to join ${input.workspaceName} on Hex`,
  )
  const html = wrapLayout({
    workspaceName: input.workspaceName,
    heading: `Join ${input.workspaceName}`,
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      <strong>${escapeHtml(input.inviterName)}</strong> invited you to join
      <strong>${escapeHtml(input.workspaceName)}</strong> as <strong>${escapeHtml(input.role)}</strong>.
      Sign in with the email address this invitation was sent to.
    </p>`,
    ctaLabel: 'Accept invitation',
    ctaUrl: input.acceptUrl,
  })
  const text = `${input.inviterName} invited you to join ${input.workspaceName} on Hex as ${input.role}.\n\nAccept invitation: ${input.acceptUrl}`
  return { subject, html, text }
}

export function buildPasswordResetEmail(input: {
  resetUrl: string
  expiresInMinutes?: number
}): EmailTemplateOutput {
  const expiresInMinutes = Math.max(1, Math.round(input.expiresInMinutes ?? 60))
  const expiryLabel = expiresInMinutes === 1 ? '1 minute' : `${expiresInMinutes} minutes`
  const trimmedUrl = input.resetUrl.trim()
  const safeTextUrl = isSafeHttpUrl(trimmedUrl) ? trimmedUrl : '#'
  const subject = sanitizeEmailSubject('Reset your Hex password')
  const html = wrapLayout({
    workspaceName: 'Hex',
    heading: 'Reset your password',
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      We received a request to reset your Hex password. Use the button below to choose a new password.
      This link expires in <strong>${escapeHtml(expiryLabel)}</strong>.
    </p>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#40484b;">
      If you did not request a password reset, you can safely ignore this email.
    </p>`,
    ctaLabel: 'Reset password',
    ctaUrl: trimmedUrl,
  })
  const text = `We received a request to reset your Hex password. This link expires in ${expiryLabel}.\n\nReset password: ${safeTextUrl}\n\nIf you did not request a password reset, you can safely ignore this email.`
  return { subject, html, text }
}

export function buildEmailVerificationEmail(input: {
  verifyUrl: string
  expiresInHours?: number
}): EmailTemplateOutput {
  const expiresInHours = Math.max(1, Math.round(input.expiresInHours ?? 24))
  const expiryLabel = expiresInHours === 1 ? '1 hour' : `${expiresInHours} hours`
  const trimmedUrl = input.verifyUrl.trim()
  const safeTextUrl = isSafeHttpUrl(trimmedUrl) ? trimmedUrl : '#'
  const subject = sanitizeEmailSubject('Verify your Hex email address')
  const html = wrapLayout({
    workspaceName: 'Hex',
    heading: 'Verify your email address',
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      Please confirm your email address to unlock team invitations, client notifications, and additional workspaces.
      This link expires in <strong>${escapeHtml(expiryLabel)}</strong>.
    </p>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#40484b;">
      If you did not create a Hex account, you can safely ignore this email.
    </p>`,
    ctaLabel: 'Verify email',
    ctaUrl: trimmedUrl,
  })
  const text = `Please verify your Hex email address to unlock team invitations, client notifications, and additional workspaces. This link expires in ${expiryLabel}.\n\nVerify email: ${safeTextUrl}\n\nIf you did not create a Hex account, you can safely ignore this email.`
  return { subject, html, text }
}

function formatReminderNoteHtml(note?: string | null): string {
  const trimmed = note?.trim()
  if (!trimmed) return ''
  const escaped = escapeHtml(trimmed).replace(/\r?\n/g, '<br />')
  return `<div style="margin:14px 0 0;padding:12px 14px;background:#f9f9fa;border-left:3px solid #003441;border-radius:6px;font-size:13px;line-height:1.5;color:#191c1d;">
      <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;color:#40484b;margin-bottom:4px;">Note from studio</div>
      ${escaped}
    </div>`
}

function formatReminderNoteText(note?: string | null): string {
  const trimmed = note?.trim()
  if (!trimmed) return ''
  return `\n\nNote from studio:\n${trimmed}`
}

export function buildMilestoneReminderEmail(input: {
  workspaceName: string
  projectTitle: string
  milestoneTitle: string
  amountMinor: number
  currency: CurrencyCode
  note?: string | null
  portalUrl: string
}): EmailTemplateOutput {
  const formatted = formatMoney(money(input.amountMinor, input.currency))
  const subject = sanitizeEmailSubject(
    `Reminder: Milestone awaiting review — ${input.milestoneTitle} (${input.projectTitle})`,
  )
  const html = wrapLayout({
    workspaceName: input.workspaceName,
    heading: 'Reminder: Milestone awaiting sign-off',
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      Friendly reminder from <strong>${escapeHtml(input.workspaceName)}</strong> that deliverable
      <strong>${escapeHtml(input.milestoneTitle)}</strong> (${escapeHtml(formatted)})
      on <strong>${escapeHtml(input.projectTitle)}</strong> is still waiting for your review and sign-off.
    </p>${formatReminderNoteHtml(input.note)}`,
    ctaLabel: 'Review & sign off',
    ctaUrl: input.portalUrl,
  })
  const text = `Friendly reminder from ${input.workspaceName}: "${input.milestoneTitle}" (${formatted}) on "${input.projectTitle}" is awaiting your review and sign-off.${formatReminderNoteText(input.note)}\n\nReview & sign off: ${input.portalUrl}`
  return { subject, html, text }
}

export function buildChangeOrderReminderEmail(input: {
  workspaceName: string
  projectTitle: string
  changeOrderTitle: string
  amountDeltaMinor: number
  daysDelta: number
  currency: CurrencyCode
  note?: string | null
  portalUrl: string
}): EmailTemplateOutput {
  const amount = formatSignedAmount(input.amountDeltaMinor, input.currency)
  const timeline =
    input.daysDelta === 0
      ? 'No schedule change'
      : `${input.daysDelta > 0 ? '+' : '-'}${Math.abs(input.daysDelta)} ${Math.abs(input.daysDelta) === 1 ? 'day' : 'days'}`
  const label = input.amountDeltaMinor < 0 ? 'Scope credit' : 'Change order'
  const subject = sanitizeEmailSubject(
    `Reminder: ${label} awaiting approval — ${input.changeOrderTitle} (${amount})`,
  )
  const html = wrapLayout({
    workspaceName: input.workspaceName,
    heading: `Reminder: ${label} awaiting approval`,
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      Friendly reminder from <strong>${escapeHtml(input.workspaceName)}</strong> that
      <strong>${escapeHtml(input.changeOrderTitle)}</strong> on
      <strong>${escapeHtml(input.projectTitle)}</strong> is awaiting your decision.
    </p>
    <p style="margin:0;font-size:14px;color:#191c1d;">
      <strong>Price impact:</strong> ${escapeHtml(amount)} &middot; <strong>Timeline:</strong> ${escapeHtml(timeline)}
    </p>${formatReminderNoteHtml(input.note)}`,
    ctaLabel: 'Review change order',
    ctaUrl: input.portalUrl,
  })
  const text = `Friendly reminder from ${input.workspaceName}: ${label.toLowerCase()} "${input.changeOrderTitle}" on "${input.projectTitle}" is awaiting your approval.\nPrice impact: ${amount}\nTimeline: ${timeline}${formatReminderNoteText(input.note)}\n\nReview: ${input.portalUrl}`
  return { subject, html, text }
}

export function buildInvoiceReminderEmail(input: {
  workspaceName: string
  projectTitle: string
  invoiceNumber: string
  totalMinor: number
  currency: CurrencyCode
  dueDate?: string | null
  isOverdue?: boolean
  note?: string | null
  portalUrl: string
}): EmailTemplateOutput {
  const total = formatMoney(money(input.totalMinor, input.currency))
  const isOverdue = input.isOverdue === true
  const dueText = input.dueDate
    ? isOverdue
      ? `Overdue (was due ${input.dueDate})`
      : `Due ${input.dueDate}`
    : isOverdue
      ? 'Past due'
      : 'Due upon receipt'
  const subject = sanitizeEmailSubject(
    isOverdue
      ? `Overdue reminder: Invoice ${input.invoiceNumber} from ${input.workspaceName} (${total})`
      : `Reminder: Invoice ${input.invoiceNumber} from ${input.workspaceName} (${total})`,
  )
  const html = wrapLayout({
    workspaceName: input.workspaceName,
    heading: isOverdue
      ? `Overdue reminder: Invoice ${input.invoiceNumber}`
      : `Reminder: Invoice ${input.invoiceNumber}`,
    bodyHtml: `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#40484b;">
      Friendly reminder from <strong>${escapeHtml(input.workspaceName)}</strong> regarding invoice
      <strong>${escapeHtml(input.invoiceNumber)}</strong> for
      <strong>${escapeHtml(input.projectTitle)}</strong>.
    </p>
    <p style="margin:0;font-size:14px;color:#191c1d;">
      <strong>Total:</strong> ${escapeHtml(total)} &middot; ${escapeHtml(dueText)}
    </p>${formatReminderNoteHtml(input.note)}`,
    ctaLabel: 'View & pay invoice',
    ctaUrl: input.portalUrl,
  })
  const text = `${isOverdue ? 'Overdue reminder' : 'Friendly reminder'} from ${input.workspaceName} regarding invoice ${input.invoiceNumber} for "${input.projectTitle}".\nTotal: ${total}\n${dueText}${formatReminderNoteText(input.note)}\n\nView & pay: ${input.portalUrl}`
  return { subject, html, text }
}
