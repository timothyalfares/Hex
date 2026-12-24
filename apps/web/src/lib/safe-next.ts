const ACCEPT_INVITE_PATH = /^\/accept-invite\/[A-Za-z0-9_-]{1,128}$/

/** Returns a same-origin post-auth redirect target, or null. Only invite links are allowed. */
export function safeNextPath(value: string | null | undefined): string | null {
  return value && ACCEPT_INVITE_PATH.test(value) ? value : null
}

export function readAuthQuery(): { next: string | null; email: string } {
  const params = new URLSearchParams(window.location.search)
  return { next: safeNextPath(params.get('next')), email: params.get('email') ?? '' }
}
