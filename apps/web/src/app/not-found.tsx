import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-low px-5 py-12">
      <div className="w-full max-w-md rounded-2xl border border-surface-highest bg-surface p-8 text-center">
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary">404</p>
        <h1 className="mt-2 font-headline text-2xl font-bold text-on-surface">Page not found</h1>
        <p className="mt-2 text-sm text-on-surface-variant">
          The page you are looking for does not exist or may have been moved.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/dashboard/projects"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-opacity hover:opacity-90"
          >
            Go to dashboard
          </Link>
          <Link
            href="/"
            className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-semibold text-on-surface hover:bg-surface-container"
          >
            Home
          </Link>
        </div>
      </div>
    </main>
  )
}
