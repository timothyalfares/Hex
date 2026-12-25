const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** Formats an ISO date (`YYYY-MM-DD`) or timestamp in UTC (e.g., `24 Dec 2026`). */
export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const normalized = iso.length === 10 ? `${iso}T00:00:00Z` : iso
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return ''
  return SHORT_DATE_FORMATTER.format(date)
}
