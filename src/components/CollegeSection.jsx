import { useMemo, useState } from 'react'
import { MAJORS, MAJOR_GROUPS, MAJOR_MAP } from '../data/majors'
import { COLLEGE_MAP, TOP_COLLEGES } from '../data/colleges'
import { UT_AUSTIN } from '../data/collegeRates'
import {
  BANDS,
  bandFor,
  chanceFor,
  learnMoreUrl,
  planBonus,
  problemWith,
  readNumbers,
  roundChance,
  startingRate,
  suggestMajors,
  topTenPercent,
} from '../lib/college'
import { DeptBadge, Empty, Icon, tick, useEntrance } from './Bits'

const TRACK_NAMES = { cs: 'computer science', engineering: 'engineering', business: 'business', nursing: 'nursing', film: 'film' }

/**
 * Where the four years could lead: majors the plan points toward, the top 30
 * colleges for the one a student picks, and a rough chance at each from their
 * GPA and test scores. Nothing typed here leaves the device.
 */
export function CollegeSection({ courses, school, saved, onSave, onOpenPlanner }) {
  const [typed, setTyped] = useState(() => ({ uw: '', w: '', sat: '', act: '', ...saved.numbers }))
  const major = MAJOR_MAP[saved.major] || null

  const suggestions = useMemo(() => suggestMajors(courses), [courses])
  const student = useMemo(
    () => ({ ...readNumbers(typed), schoolId: school.id, planBonus: planBonus(courses) }),
    [typed, school.id, courses]
  )

  const pickMajor = (id) => {
    tick()
    onSave({ major: id })
  }
  const type = (key, value) => {
    const next = { ...typed, [key]: value }
    setTyped(next)
    onSave({ numbers: next })
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[21rem_minmax(0,1fr)]">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <section className="card p-5" aria-labelledby="major-title">
          <h3 id="major-title" className="section-title">
            Your major
          </h3>
          <label htmlFor="target-major" className="label mt-3 block">
            What do you want to study?
          </label>
          <MajorSelect value={major?.id} onChange={pickMajor} />
          <Suggestions
            suggestions={suggestions}
            planned={courses.length}
            hasCatalog={school.catalog}
            chosen={major?.id}
            onPick={pickMajor}
            onOpenPlanner={onOpenPlanner}
          />
        </section>

        <Numbers typed={typed} westlake={school.id === 'westlake'} onType={type} />
      </div>

      {major ? (
        <CollegeList key={major.id} major={major} student={student} />
      ) : (
        <Empty
          icon="flag"
          title="Pick a major to see its colleges"
          body="You get the top 30 colleges for it, and your chance at each one once your GPA is in."
        />
      )}
    </div>
  )
}

function MajorSelect({ value, onChange }) {
  return (
    <div className="relative mt-1.5">
      <select
        id="target-major"
        className={`field cursor-pointer appearance-none pr-11 font-semibold ${value ? '' : 'text-muted'}`}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="" disabled>
          Choose a major
        </option>
        {MAJOR_GROUPS.map((group) => (
          <optgroup key={group} label={group}>
            {MAJORS.filter((m) => m.group === group).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <Icon
        name="chevron-down"
        size={18}
        stroke={2.2}
        className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted"
      />
    </div>
  )
}

function Suggestions({ suggestions, planned, hasCatalog, chosen, onPick, onOpenPlanner }) {
  if (!suggestions.length) {
    // Without a catalog there is no planner to fill, so there is nothing to suggest from.
    if (!hasCatalog) return null
    return (
      <div className="mt-4 rounded-2xl bg-sunk/70 p-3.5 text-[13.5px] leading-snug text-ink-2">
        {planned
          ? 'Your plan is mostly core classes so far. Add a few electives and majors that fit will show up here.'
          : 'Not sure yet? Fill in your 4 year planner and majors that fit your classes will show up here.'}
        <button type="button" onClick={onOpenPlanner} className="mt-2 flex items-center gap-1 font-semibold text-brand-ink">
          Open the planner
          <Icon name="arrow-right" size={15} stroke={2.3} />
        </button>
      </div>
    )
  }
  return (
    <div className="mt-5">
      <p className="label">Your 4 year plan points to</p>
      <div className="mt-2 space-y-2">
        {suggestions.map(({ major, why }) => {
          const on = major.id === chosen
          return (
            <button
              key={major.id}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(major.id)}
              className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 pr-3 text-left transition-[background-color,border-color,transform] duration-200 ease-out active:scale-[0.98] ${
                on ? 'border-brand bg-brand-wash' : 'border-line hover:border-brand/40 hover:bg-brand-wash'
              }`}
            >
              <DeptBadge dept={why[0].dept} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold leading-snug text-ink">{major.label}</span>
                <span className="clamp-2 block text-[12.5px] leading-snug text-muted">
                  {why.slice(0, 3).map((c) => c.name.replace(/\s*\(.*?\)/g, '')).join(', ')}
                </span>
              </span>
              <Icon
                name={on ? 'check' : 'chevron-right'}
                size={17}
                stroke={2.4}
                className={on ? 'text-brand-ink' : 'text-muted'}
              />
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Numbers({ typed, westlake, onType }) {
  const boxes = [
    { id: 'uw', label: 'Unweighted GPA', hint: '3.85', mode: 'decimal' },
    { id: 'w', label: 'Weighted GPA', hint: westlake ? '101.4' : '4.4', mode: 'decimal' },
    { id: 'sat', label: 'SAT', hint: '1400', mode: 'numeric' },
    { id: 'act', label: 'ACT', hint: '31', mode: 'numeric' },
  ]
  return (
    <section className="card p-5" aria-labelledby="numbers-title">
      <h3 id="numbers-title" className="section-title">
        Your numbers
      </h3>
      <p className="mt-1 text-[13px] leading-snug text-muted">
        {westlake
          ? 'Fill in what you have. The GPA on a Westlake transcript is weighted and out of 100, so type it just like that.'
          : 'Fill in what you have. A GPA out of 4 or out of 100 both work.'}
      </p>
      <div className="mt-3.5 grid grid-cols-2 gap-3">
        {boxes.map((box) => (
          <NumberBox key={box.id} {...box} value={typed[box.id]} onChange={(v) => onType(box.id, v)} />
        ))}
      </div>
      <p className="mt-3.5 flex items-center gap-1.5 text-[12.5px] text-muted">
        <Icon name="lock" size={14} />
        These stay on this device.
      </p>
    </section>
  )
}

function NumberBox({ id, label, hint, mode, value, onChange }) {
  const [editing, setEditing] = useState(false)
  // Not while typing: "1" is not a wrong SAT score, it is the start of one.
  const problem = editing ? null : problemWith(id, value)
  return (
    <div>
      <label htmlFor={`num-${id}`} className="label block">
        {label}
      </label>
      <input
        id={`num-${id}`}
        className={`field tnum mt-1.5 text-[17px] font-semibold placeholder:font-medium ${problem ? 'border-warn' : ''}`}
        inputMode={mode}
        autoComplete="off"
        maxLength={6}
        placeholder={hint}
        value={value}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))}
        aria-invalid={!!problem}
        aria-describedby={problem ? `num-${id}-fix` : undefined}
      />
      {problem && (
        <p id={`num-${id}-fix`} className="mt-1 text-[12px] leading-snug text-warn-ink">
          {problem}
        </p>
      )}
    </div>
  )
}

function CollegeList({ major, student }) {
  const [byChance, setByChance] = useState(false)

  const rows = useMemo(
    () =>
      TOP_COLLEGES[major.id].map((id, i) => {
        const college = COLLEGE_MAP[id]
        const start = startingRate(college, major)
        const chance = chanceFor(college, major, student)
        return { college, rank: i + 1, start, chance, band: chance == null ? null : bandFor(chance, start.rate) }
      }),
    [major, student]
  )
  const scored = rows.some((r) => r.chance != null)
  const shown = byChance && scored ? [...rows].sort((a, b) => (b.chance ?? -1) - (a.chance ?? -1)) : rows

  return (
    <section className="card animate-rise-in overflow-hidden" aria-labelledby="colleges-title">
      <div className="p-5 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h3 id="colleges-title" className="text-[20px] font-bold leading-tight text-ink">
            Top {rows.length} for {major.label.replace(/ \(.*\)/, '').toLowerCase().replace('tv', 'TV').replace('english', 'English')}
          </h3>
          {scored && (
            <div className="flex gap-1.5" role="group" aria-label="Sort colleges">
              <button type="button" aria-pressed={!byChance} onClick={() => setByChance(false)} className={`chip ${byChance ? '' : 'chip-on'}`}>
                Top ranked
              </button>
              <button type="button" aria-pressed={byChance} onClick={() => setByChance(true)} className={`chip ${byChance ? 'chip-on' : ''}`}>
                Best chance
              </button>
            </div>
          )}
        </div>

        {scored ? (
          <>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
              {BANDS.map((b) => (
                <span key={b.id} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: b.tone }} />
                  <span className="tnum font-bold text-ink">{rows.filter((r) => r.band === b).length}</span>
                  {b.label.toLowerCase()}
                </span>
              ))}
            </div>
            <p className="mt-2 max-w-xl text-[13px] leading-snug text-muted">
              Your chances are a rough estimate from your GPA and scores.{' '}
              {major.portfolio
                ? 'For this major your portfolio can matter even more.'
                : major.audition
                  ? 'For this major your audition can matter even more.'
                  : 'Essays, activities and who else applies count too.'}
            </p>
          </>
        ) : (
          <p className="mt-2 text-[13.5px] leading-snug text-muted">
            Add your GPA or a test score to see your chance at each one.
          </p>
        )}
      </div>

      <ol className="border-t border-line">
        {shown.map((row, i) => (
          <CollegeRow key={row.college.id} {...row} scored={scored} major={major} student={student} delay={Math.min(i, 10) * 35} />
        ))}
      </ol>

      <details className="group border-t border-line px-5 py-4 text-[13px] leading-relaxed text-muted">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-ink-2 [&::-webkit-details-marker]:hidden">
          How this list is made
          <Icon name="chevron-down" size={15} stroke={2.3} className="transition-transform duration-200 group-open:rotate-180" />
        </summary>
        <p className="mt-2 max-w-2xl">
          The order is Clearpath&apos;s own, from public data.{' '}
          {major.group === 'Arts and design' && major.id !== 'architecture'
            ? 'It weighs how selective the college is, how many people graduate in this major, and how much of the college is built around it.'
            : 'It weighs research in the field, how selective the college is, what its graduates earn, and how many people graduate in this major.'}{' '}
          Acceptance rates and test scores come from the US Department of Education, or from the college where it publishes a
          rate for your major or for students from Texas. Other public colleges outside Texas can be harder than they look here.
        </p>
      </details>
    </section>
  )
}

function CollegeRow({ college, rank, start, chance, band, scored, major, student, delay }) {
  const on = useEntrance(delay)
  const pct = chance == null ? null : roundChance(chance)
  const note = noteFor({ college, start, major, student })
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-start gap-x-3 border-b border-line/70 px-4 py-3.5 last:border-b-0 sm:px-5">
      <span className="tnum mt-0.5 grid h-8 w-8 place-items-center rounded-xl bg-sunk text-[13.5px] font-bold text-ink-2">
        <span className="sr-only">Ranked </span>
        {rank}
      </span>

      <div className="min-w-0">
        <p className="text-[15.5px] font-bold leading-snug text-ink">{college.name}</p>
        <p className="mt-0.5 text-[12.5px] leading-snug text-muted">
          {college.city}, {college.state} · {college.isPublic ? 'Public' : 'Private'}
        </p>
        {/* Each fact stays in one piece, so a narrow phone breaks between them and never leaves a stray dot. */}
        <p className="mt-0.5 flex flex-wrap gap-x-2.5 text-[12.5px] leading-snug text-muted">
          <span className="font-semibold text-ink-2">{rateLine(start, college, major)}</span>
          {college.tests === 'blind' ? (
            <span>Ignores SAT and ACT</span>
          ) : (
            college.sat && <span className="tnum whitespace-nowrap">SAT {college.sat[0]} to {college.sat[1]}</span>
          )}
        </p>
        {note && <p className="mt-1 text-[12.5px] leading-snug text-ink-2">{note}</p>}
        <a
          href={learnMoreUrl(college)}
          target="_blank"
          rel="noopener noreferrer"
          className="-mb-1.5 mt-0.5 inline-flex items-center gap-1 py-1.5 text-[13px] font-semibold text-brand-ink hover:underline"
        >
          Learn more
          <span className="sr-only"> about {college.name}, opens in a new tab</span>
          <Icon name="arrow-out" size={14} stroke={2.2} />
        </a>
      </div>

      {pct == null && scored && (
        <p className="w-[4.75rem] pt-1 text-right text-[12px] leading-snug text-muted sm:w-24">Needs your GPA</p>
      )}
      {pct != null && (
        <div className="w-[4.75rem] text-right sm:w-24" style={{ '--tone': band.tone }}>
          <p className="tone-text-lg tnum text-[22px] font-bold leading-none">
            <span className="sr-only">Your chance: about </span>
            {pct}%
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunk" aria-hidden>
            <div
              className="tone-fill h-full rounded-full transition-[width] duration-700 ease-out"
              style={{ width: on ? `${Math.max(4, pct)}%` : '0%' }}
            />
          </div>
          <p className="tone-text mt-1.5 text-[12px] font-semibold">{band.label}</p>
        </div>
      )}
    </li>
  )
}

const asPercent = (rate) => `${rate < 0.1 ? Math.max(1, Math.round(rate * 100)) : Math.round(rate * 100)}%`

function rateLine(start, college, major) {
  if (start.why === 'major') return `Accepts ${asPercent(start.rate)} for ${TRACK_NAMES[major.track]}`
  if (start.why === 'out-of-state') return `Accepts ${asPercent(start.rate)} from out of state`
  if (college.id === UT_AUSTIN) return `Accepts ${asPercent(start.rate)} of Texans`
  return `Accepts ${asPercent(start.rate)}`
}

/** The one thing about this college that changes the estimate, if there is one. */
function noteFor({ college, start, major, student }) {
  const harder = start.why === 'harder' ? TRACK_NAMES[major.track] : null
  if (college.state === 'TX' && college.isPublic) {
    const share = college.id === UT_AUSTIN ? '5%' : '10%'
    if (share === '10%' && !harder && topTenPercent(student, student.schoolId)) {
      return 'Your weighted GPA would have made the top 10% last year, which gets in automatically.'
    }
    return `The top ${share} of your class gets in automatically${harder ? `, but not always for ${harder}` : ''}.`
  }
  return harder ? `Getting in for ${harder} is harder than for the college overall.` : null
}
