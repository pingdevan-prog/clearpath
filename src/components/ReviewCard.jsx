import { useState } from 'react'
import { FACTORS, toneFor } from '../lib/metrics'
import { REPORT_REASONS } from '../lib/moderation'
import { ordinal } from '../lib/stats'
import { Avatar, Icon, SampleChip, tick } from './Bits'

/** One review, as readers see it. `children` goes along the bottom. */
export function ReviewCard({ review, index = 0, children }) {
  const who = review.anon === false && review.author ? review.author : null
  return (
    <article className="card p-4 animate-rise-in" style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {who ? (
            <Avatar profile={who} size={34} />
          ) : (
            <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-sunk text-muted">
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="10" cy="7.5" r="3" />
                <path d="M4.5 16.5c1.1-2.7 3.1-3.9 5.5-3.9s4.4 1.2 5.5 3.9" strokeLinecap="round" />
              </svg>
            </span>
          )}
          <div className="text-[13px] leading-tight">
            <div className="flex items-center gap-1.5 font-semibold text-ink">
              {who ? who.name : 'Anonymous'}
              {review.sample && <SampleChip />}
            </div>
            <div className="text-muted">
              {review.gradeTaken ? `Took it in ${ordinal(review.gradeTaken)} grade` : 'Grade not given'}
              {review.year ? ` · ${review.year}` : ''}
            </div>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-bold ${
            review.takeAgain ? 'bg-good-soft text-good-ink' : 'bg-warn-soft text-warn-ink'
          }`}
        >
          <Icon name={review.takeAgain ? 'check' : 'x'} size={13} stroke={2.6} />
          {review.takeAgain ? 'Would retake' : 'Would not retake'}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        {FACTORS.map((f) => {
          const v = review.scores?.[f.key]
          const tone = toneFor(f.key, v)
          return (
            <div key={f.key}>
              <div className="flex items-baseline gap-1">
                <span className="tone-text tnum text-[16px] font-bold leading-none" style={{ '--tone': tone }}>
                  {typeof v === 'number' ? v : '–'}
                </span>
                <span className="text-[10.5px] text-muted">/10</span>
              </div>
              <div className="mt-1 text-[12px] font-medium text-muted">{f.short}</div>
            </div>
          )
        })}
      </div>

      {review.note && (
        <p className="mt-3.5 border-t border-line pt-3 text-[14.5px] leading-relaxed text-ink-2">{review.note}</p>
      )}

      {(review.tags?.length > 0 || review.hours) && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {review.hours && (
            <span className="rounded-full bg-sunk px-2.5 py-1 text-[11.5px] font-medium text-ink-2">
              {review.hours} hrs/week
            </span>
          )}
          {review.tags?.map((t) => (
            <span key={t} className="rounded-full bg-sunk px-2.5 py-1 text-[11.5px] font-medium text-ink-2">
              {t}
            </span>
          ))}
        </div>
      )}

      {children}
    </article>
  )
}

/** Tell Clearpath something is wrong with a review. Picking a reason sends it. */
export function ReportButton({ done, onReport }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const send = async (reason) => {
    tick()
    setBusy(true)
    setError(null)
    try {
      await onReport(reason)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <p role="status" className="mt-3 flex items-center gap-1.5 text-[12.5px] font-semibold text-muted">
        <Icon name="check" size={14} stroke={2.4} />
        Reported. Thank you.
      </p>
    )
  }
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="-mb-1.5 -ml-2 mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[12.5px] font-semibold text-muted transition-colors hover:bg-warn-soft hover:text-warn-ink"
      >
        <Icon name="flag" size={14} stroke={2} />
        Report
      </button>
    )
  }
  return (
    <div className="mt-3 animate-rise-in border-t border-line pt-3" role="group" aria-label="Report this review">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13.5px] font-bold text-ink">What is wrong with it?</p>
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className="text-[12.5px] font-semibold text-muted hover:text-ink">
          Cancel
        </button>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {REPORT_REASONS.map((r) => (
          <button key={r.value} type="button" disabled={busy} onClick={() => send(r.value)} className="chip disabled:opacity-50">
            {r.label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-2.5 text-[13px] text-warn-ink">
          {error}
        </p>
      )}
    </div>
  )
}
