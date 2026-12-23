'use client'

import { CheckCircle2, Pause, Play } from 'lucide-react'
import { useEffect, useState } from 'react'

const TOTAL_SECONDS = 15
const CHAPTER_SECONDS = 5
const TICK_MS = 100

const CHAPTERS = [
  {
    id: 'sign-off',
    label: '01 Sign-off',
    startSec: 0,
  },
  {
    id: 'change-order',
    label: '02 Change order',
    startSec: 5,
  },
  {
    id: 'invoice',
    label: '03 Paid invoice',
    startSec: 10,
  },
] as const

export function HeroDemoPlayer() {
  const [elapsedMs, setElapsedMs] = useState(0)
  const [playing, setPlaying] = useState(true)

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) {
      setPlaying(false)
    }
  }, [])

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      setElapsedMs((prev) => {
        const next = prev + TICK_MS
        return next >= TOTAL_SECONDS * 1000 ? 0 : next
      })
    }, TICK_MS)
    return () => window.clearInterval(timer)
  }, [playing])

  const elapsedSec = elapsedMs / 1000
  const chapterIndex = Math.min(CHAPTERS.length - 1, Math.floor(elapsedSec / CHAPTER_SECONDS))
  const chapter = CHAPTERS[chapterIndex] ?? CHAPTERS[0]
  const chapterProgressPct = Math.min(
    100,
    Math.max(0, ((elapsedSec - chapter.startSec) / CHAPTER_SECONDS) * 100),
  )

  function handleSelectChapter(index: number) {
    const target = CHAPTERS[index]
    if (!target) return
    setElapsedMs(target.startSec * 1000)
  }

  const signOffConfirmed = elapsedSec >= 2
  const changeOrderApproved = elapsedSec >= 7
  const invoicePaid = elapsedSec >= 12

  return (
    <div className="overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-lowest">
      {/* Minimal window bar */}
      <div className="flex items-center justify-between gap-3 border-b border-outline-variant/50 bg-surface px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-surface-highest" />
            <span className="h-2.5 w-2.5 rounded-full bg-surface-highest" />
            <span className="h-2.5 w-2.5 rounded-full bg-surface-highest" />
          </span>
          <span className="ml-1 truncate rounded-md border border-outline-variant/40 bg-surface-lowest px-2.5 py-0.5 font-mono text-[11px] text-on-surface-variant">
            acme.hex.app
          </span>
        </div>

        <button
          type="button"
          onClick={() => setPlaying((prev) => !prev)}
          aria-label={playing ? 'Pause walkthrough' : 'Play walkthrough'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-outline-variant/50 bg-surface-lowest text-on-surface transition hover:bg-surface-low"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Walkthrough canvas */}
      <div className="min-h-[236px] bg-surface-low/60 p-5 sm:p-6">
        {chapter.id === 'sign-off' ? (
          <div className="space-y-4">
            <div>
              <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-outline">
                Client Portal
              </p>
              <p className="mt-0.5 font-headline text-base font-bold text-on-surface">
                Website Redesign
              </p>
            </div>

            <div className="rounded-xl border border-outline-variant/50 bg-surface-lowest p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-on-surface">
                    Homepage &amp; Design System
                  </p>
                  <p className="mt-0.5 text-xs text-on-surface-variant">Milestone 1</p>
                </div>
                <p className="font-mono text-sm font-semibold tabular-nums text-on-surface">
                  $4,500
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/40 pt-3">
                {signOffConfirmed ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success-container px-3 py-1 text-xs font-semibold text-on-success-container">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Signed off by Jane
                  </span>
                ) : (
                  <span className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-on-primary">
                    Sign off milestone
                  </span>
                )}
                <span className="font-mono text-[11px] text-outline">
                  {signOffConfirmed ? 'Approved · Ready to bill' : 'Ready for review'}
                </span>
              </div>
            </div>
          </div>
        ) : null}

        {chapter.id === 'change-order' ? (
          <div className="space-y-4">
            <div>
              <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-outline">
                Change Order
              </p>
              <p className="mt-0.5 font-headline text-base font-bold text-on-surface">
                Extra Campaign Page
              </p>
            </div>

            <div className="rounded-xl border border-outline-variant/50 bg-surface-lowest p-4">
              <div className="grid grid-cols-3 gap-3 text-left">
                <div>
                  <p className="text-[11px] text-outline">Extra fee</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-on-surface">
                    +$1,200
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-outline">Timeline</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-on-surface">
                    +3 days
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-outline">New total</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-primary">
                    {changeOrderApproved ? '$5,700' : '$4,500'}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/40 pt-3">
                {changeOrderApproved ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success-container px-3 py-1 text-xs font-semibold text-on-success-container">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approved · Ready to bill
                  </span>
                ) : (
                  <span className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-on-primary">
                    Approve change order
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {chapter.id === 'invoice' ? (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-outline">
                  Triggered Invoice
                </p>
                <p className="mt-0.5 font-headline text-base font-bold text-on-surface">
                  Invoice #HEX-0001
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  invoicePaid
                    ? 'bg-success-container text-on-success-container'
                    : 'bg-primary-tint text-primary'
                }`}
              >
                {invoicePaid ? 'Paid via Stripe' : 'Issued'}
              </span>
            </div>

            <div className="rounded-xl border border-outline-variant/50 bg-surface-lowest p-4">
              <div className="space-y-1.5 text-xs text-on-surface-variant">
                <div className="flex items-center justify-between">
                  <span>Homepage &amp; Design System</span>
                  <span className="font-mono tabular-nums text-on-surface">$4,500</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Extra Campaign Page</span>
                  <span className="font-mono tabular-nums text-on-surface">$1,200</span>
                </div>
                <div className="flex items-center justify-between border-t border-outline-variant/40 pt-2 text-sm font-semibold text-on-surface">
                  <span>Total (incl. tax)</span>
                  <span className="font-mono tabular-nums">$6,270</span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-outline-variant/40 pt-3 font-mono text-[11px] text-outline">
                <span>{invoicePaid ? 'Paid via Stripe · Receipt sent' : 'Payable in 1 click'}</span>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Chapter tabs + live progress */}
      <div className="grid grid-cols-3 border-t border-outline-variant/50 bg-surface">
        {CHAPTERS.map((item, idx) => {
          const isCurrent = idx === chapterIndex
          const isDone = idx < chapterIndex
          const fillPct = isDone ? 100 : isCurrent ? chapterProgressPct : 0
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectChapter(idx)}
              className={`relative px-3 py-2.5 text-left text-[11px] font-medium transition ${
                idx > 0 ? 'border-l border-outline-variant/40' : ''
              } ${
                isCurrent
                  ? 'bg-surface-lowest text-primary'
                  : 'text-outline hover:bg-surface-low hover:text-on-surface'
              }`}
            >
              <span className="block truncate">{item.label}</span>
              <span className="absolute inset-x-0 bottom-0 h-0.5 bg-surface-highest">
                <span
                  className="block h-full bg-primary transition-[width] duration-100"
                  style={{ width: `${fillPct}%` }}
                />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
