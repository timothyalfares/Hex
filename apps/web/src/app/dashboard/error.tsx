'use client'

import Link from 'next/link'

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <div className="mx-auto max-w-lg py-12">
      <div className="rounded-2xl border border-surface-highest bg-surface p-7">
        <h1 className="font-headline text-xl font-bold text-on-surface">
          Unable to load this page
        </h1>
        <p className="mt-2 text-sm text-on-surface-variant">
          Something went wrong while loading workspace data. Your records are safe — try refreshing
          or returning to Projects.
        </p>
        {error.digest ? (
          <p className="mt-3 text-xs text-on-surface-variant">
            Reference ID: <code className="font-mono text-on-surface">{error.digest}</code>
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-opacity hover:opacity-90"
          >
            Try again
          </button>
          <Link
            href="/dashboard/projects"
            className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-semibold text-on-surface hover:bg-surface-container"
          >
            Back to projects
          </Link>
        </div>
      </div>
    </div>
  )
}
