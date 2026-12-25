'use client'

import { inferDeliverableLinkLabel, isSafeDeliverableUrl } from '@hex/core/deliverables'
import { ExternalLink } from 'lucide-react'

export interface DeliverableLinkPillProps {
  url?: string | null
  label?: string | null
  variant?: 'portal' | 'dashboard'
}

/**
 * Renders a safe external deliverable/preview button (`https://` only, no referrer, noopener).
 * Returns `null` when absent or invalid so items without links stay completely clean.
 */
export function DeliverableLinkPill({
  url,
  label,
  variant = 'dashboard',
}: DeliverableLinkPillProps) {
  if (!url || !isSafeDeliverableUrl(url)) {
    return null
  }
  const trimmed = url.trim()
  const displayLabel = label?.trim() || inferDeliverableLinkLabel(trimmed)

  const className =
    variant === 'portal'
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary-tint px-3 py-1.5 text-xs font-semibold text-primary transition-colors duration-150 hover:bg-secondary-container'
      : 'inline-flex items-center gap-1 rounded-md border border-surface-highest bg-surface-lowest px-2.5 py-1 text-xs font-semibold text-primary transition-colors duration-150 hover:border-primary/40 hover:bg-primary-tint'

  return (
    <a href={trimmed} target="_blank" rel="noopener noreferrer nofollow" className={className}>
      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{displayLabel}</span>
    </a>
  )
}
