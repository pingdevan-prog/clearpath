import { useState } from 'react'
import { REASONS, REPORT_REASONS } from '../lib/moderation'
import { BackButton, Empty, Icon } from './Bits'
import { ReviewCard } from './ReviewCard'

/**
 * Reviews the check held back and reviews readers reported, for a moderator to
 * keep or remove. Nothing here says which account wrote or reported one.
 */
export function ModerationView({ queue, courseName, onDecide, onBack }) {
  return (
    <div className="wrap py-6 sm:py-9">
      <div className="mx-auto max-w-2xl">
        <BackButton onClick={onBack} label="You" />
        <h1 className="mt-3 text-[28px] font-bold leading-tight text-ink sm:text-[34px]">Reviews to check</h1>
        <div className="mt-6 space-y-8">
          {queue.map((item) => (
            <QueueItem key={item.id} item={item} courseName={courseName} onDecide={onDecide} />
          ))}
          {!queue.length && (
            <Empty icon="check" title="Nothing to check" body="Reviews that get held or reported show up here." />
          )}
        </div>
      </div>
    </div>
  )
}

const reportLabel = (value) => REPORT_REASONS.find((r) => r.value === value)?.label || value

/** What happened to it, in one line, and the reasons given. */
function describe(item) {
  if (item.by) {
    const n = Object.keys(item.by).length
    return {
      state: `Still up. Reported by ${n} ${n === 1 ? 'person' : 'people'}`,
      reasons: [...new Set(Object.values(item.by))].map(reportLabel),
      keep: 'Keep it up',
    }
  }
  if (item.source === 'reports') {
    return { state: 'Hidden after reports', reasons: (item.reportedAs || []).map(reportLabel), keep: 'Put it back' }
  }
  return { state: 'Not posted yet', reasons: item.reasons.map((r) => REASONS[r]?.label || r), keep: 'Post it' }
}

function QueueItem({ item, courseName, onDecide }) {
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const { state, reasons, keep } = describe(item)

  const decide = async (action) => {
    setBusy(true)
    setError(null)
    try {
      await onDecide(item.id, action)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <section aria-label={courseName(item.courseId)}>
      <h2 className="text-[18px] font-bold text-ink">{courseName(item.courseId)}</h2>
      <p className="mt-0.5 text-[13.5px] text-muted">{state}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {reasons.map((r) => (
          <span key={r} className="rounded-full bg-warn-soft px-2.5 py-1 text-[12px] font-semibold text-warn-ink">
            {r}
          </span>
        ))}
      </div>
      {item.why && <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">{item.why}</p>}

      <div className="mt-3">
        <ReviewCard review={item.entry}>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            {sure ? (
              <>
                <span className="mr-auto text-[13.5px] font-semibold text-ink">Remove it for good?</span>
                <button type="button" disabled={busy} className="btn-ghost px-4 py-2 text-[14px]" onClick={() => setSure(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="btn border border-warn/40 bg-warn-soft px-4 py-2 text-[14px] text-warn-ink hover:border-warn disabled:opacity-40"
                  onClick={() => decide('remove')}
                >
                  Yes, remove it
                </button>
              </>
            ) : (
              <>
                <button type="button" disabled={busy} className="btn-primary px-4 py-2 text-[14px]" onClick={() => decide('keep')}>
                  <Icon name="check" size={16} stroke={2.4} />
                  {keep}
                </button>
                <button type="button" disabled={busy} className="btn-ghost px-4 py-2 text-[14px]" onClick={() => setSure(true)}>
                  Remove
                </button>
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-2.5 text-[13px] text-warn-ink">
              {error}
            </p>
          )}
        </ReviewCard>
      </div>
    </section>
  )
}
