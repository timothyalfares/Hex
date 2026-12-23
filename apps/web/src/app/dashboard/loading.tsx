export default function DashboardLoading() {
  return (
    <div aria-busy="true" className="space-y-6">
      <output className="sr-only">Loading workspace page...</output>

      {/* Header bar skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-48 animate-pulse rounded-lg bg-surface-container" />
          <div className="h-4 w-72 animate-pulse rounded-md bg-surface-container" />
        </div>
        <div className="h-9 w-36 animate-pulse rounded-lg bg-surface-container" />
      </div>

      {/* 4-column KPI strip skeleton */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {['kpi-1', 'kpi-2', 'kpi-3', 'kpi-4'].map((key) => (
          <div
            key={key}
            className="rounded-xl border border-outline-variant/40 bg-surface-lowest p-4"
          >
            <div className="h-3 w-20 animate-pulse rounded bg-surface-container" />
            <div className="mt-3 h-7 w-28 animate-pulse rounded-md bg-surface-container" />
          </div>
        ))}
      </div>

      {/* Content list/card skeleton */}
      <div className="overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-lowest">
        {['row-1', 'row-2', 'row-3'].map((key, idx) => (
          <div
            key={key}
            className={`flex items-center justify-between gap-4 px-5 py-4 ${
              idx > 0 ? 'border-t border-outline-variant/30' : ''
            }`}
          >
            <div className="space-y-2">
              <div className="h-4 w-56 animate-pulse rounded bg-surface-container" />
              <div className="h-3 w-40 animate-pulse rounded bg-surface-container" />
            </div>
            <div className="h-6 w-20 animate-pulse rounded-full bg-surface-container" />
          </div>
        ))}
      </div>
    </div>
  )
}
