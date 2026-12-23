'use client'

import { ArrowRight, Hexagon } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'

const USD_WHOLE = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

export function ScopeRoiCalculator() {
  const [projectsPerMonth, setProjectsPerMonth] = useState(4)
  const [avgUnbilledScope, setAvgUnbilledScope] = useState(700)

  const monthlyRecovered = projectsPerMonth * avgUnbilledScope
  const annualRecovered = monthlyRecovered * 12

  return (
    <div className="grid gap-8 rounded-3xl border border-outline-variant/60 bg-surface-lowest p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
      <div className="lg:col-span-7">
        <p className="font-mono text-xs font-medium uppercase tracking-wider text-primary">
          ROI calculator
        </p>
        <h2 className="mt-2 font-headline text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
          What is unpaid scope creep costing you?
        </h2>

        <div className="mt-6 space-y-5">
          <div>
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="roi-projects"
                className="text-xs font-semibold text-on-surface-variant"
              >
                Active projects per month
              </label>
              <span className="rounded-md bg-primary-tint px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-primary">
                {projectsPerMonth} {projectsPerMonth === 1 ? 'project' : 'projects'} / mo
              </span>
            </div>
            <input
              id="roi-projects"
              type="range"
              min={1}
              max={30}
              step={1}
              value={projectsPerMonth}
              onChange={(e) => setProjectsPerMonth(Number(e.target.value))}
              className="mt-2.5 h-2 w-full cursor-pointer accent-primary"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-outline">
              <span>1</span>
              <span>30</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="roi-scope" className="text-xs font-semibold text-on-surface-variant">
                Avg. unbilled scope per project
              </label>
              <span className="rounded-md bg-primary-tint px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-primary">
                {USD_WHOLE.format(avgUnbilledScope)} / project
              </span>
            </div>
            <input
              id="roi-scope"
              type="range"
              min={200}
              max={5000}
              step={100}
              value={avgUnbilledScope}
              onChange={(e) => setAvgUnbilledScope(Number(e.target.value))}
              className="mt-2.5 h-2 w-full cursor-pointer accent-primary"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-outline">
              <span>$200</span>
              <span>$5,000</span>
            </div>
          </div>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-2xl bg-primary p-6 text-on-primary ring-1 ring-inset ring-white/10 sm:p-7 lg:col-span-5">
        <Hexagon
          aria-hidden="true"
          strokeWidth={1}
          className="pointer-events-none absolute -right-8 -bottom-8 h-44 w-44 text-white/[0.06]"
        />
        <div className="relative z-10">
          <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-on-primary/70">
            Recoverable revenue / year
          </p>
          <p className="mt-3 font-mono text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">
            {USD_WHOLE.format(annualRecovered)}
          </p>
          <p className="mt-2.5 text-sm leading-relaxed text-on-primary/80">
            <span className="font-mono font-semibold text-on-primary">
              {USD_WHOLE.format(monthlyRecovered)} / mo
            </span>{' '}
            currently given away for free.
          </p>

          <div className="mt-6 border-t border-white/15 pt-5">
            <Link
              href="/signup"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-surface-lowest px-4 py-2.5 text-sm font-semibold text-primary transition hover:bg-primary-tint"
            >
              Start free
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
