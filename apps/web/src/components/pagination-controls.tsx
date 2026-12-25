'use client'

interface PaginationControlsProps {
  page: number
  pageSize: number
  total: number
  loading?: boolean
  borderTop?: boolean
  onPageChange: (nextPage: number) => void
}

export function PaginationControls({
  page,
  pageSize,
  total,
  loading = false,
  borderTop = true,
  onPageChange,
}: PaginationControlsProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  if (totalPages <= 1) return null

  const startIndex = (page - 1) * pageSize + 1
  const endIndex = Math.min(page * pageSize, total)

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm${
        borderTop ? ' border-t border-surface-highest' : ''
      }`}
    >
      <p className="tabular-nums text-on-surface-variant">
        Showing {startIndex}–{endIndex} of {total}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={loading || page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container disabled:cursor-not-allowed disabled:bg-surface-low disabled:text-on-surface-variant/60"
        >
          Previous
        </button>
        <span className="px-2 tabular-nums text-on-surface-variant">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          disabled={loading || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container disabled:cursor-not-allowed disabled:bg-surface-low disabled:text-on-surface-variant/60"
        >
          Next
        </button>
      </div>
    </div>
  )
}
