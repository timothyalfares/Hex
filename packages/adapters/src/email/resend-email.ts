import type { EmailPort, SendEmailInput, SendEmailResult } from '@hex/core/ports'

export interface ResendEmailConfig {
  apiKey: string
  defaultFrom: string
  apiBaseUrl?: string
  fetchFn?: typeof fetch
}

const DEFAULT_RESEND_API_BASE_URL = 'https://api.resend.com'

export class ResendEmailAdapter implements EmailPort {
  private readonly apiKey: string
  private readonly defaultFrom: string
  private readonly apiBaseUrl: string
  private readonly fetchFn: typeof fetch

  constructor(config: ResendEmailConfig) {
    this.apiKey = config.apiKey
    this.defaultFrom = config.defaultFrom
    this.apiBaseUrl = (config.apiBaseUrl ?? DEFAULT_RESEND_API_BASE_URL).replace(/\/+$/, '')
    this.fetchFn = config.fetchFn ?? fetch
  }

  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const payload: Record<string, unknown> = {
      from: input.from ?? this.defaultFrom,
      to: Array.isArray(input.to) ? input.to : [input.to],
      subject: input.subject,
      html: input.html,
    }
    if (input.text !== undefined) {
      payload.text = input.text
    }
    if (input.replyTo !== undefined) {
      payload.reply_to = input.replyTo
    }

    const res = await this.fetchFn(`${this.apiBaseUrl}/emails`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    })

    const body = (await res.json().catch(() => null)) as { id?: unknown; message?: unknown } | null
    if (!res.ok) {
      const reason =
        typeof body?.message === 'string' && body.message.length > 0
          ? body.message
          : `Resend API request failed (${res.status}).`
      throw new Error(reason)
    }

    if (typeof body?.id !== 'string' || body.id.length === 0) {
      throw new Error('Resend API response did not include a message ID.')
    }

    return { messageId: body.id }
  }
}
