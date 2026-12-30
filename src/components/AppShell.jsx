import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Avatar, Logo, SchoolTile, prefersReducedMotion } from './Bits'

// Plan sits in the middle: it is what the rest feeds into.
const TABS = [
  { id: 'browse', label: 'Classes', icon: IconList },
  { id: 'compare', label: 'Compare', icon: IconCompare },
  { id: 'plan', label: 'Plan', icon: IconPlan },
  { id: 'write', label: 'Review', icon: IconPen },
  { id: 'you', label: 'You', icon: IconPerson },
]

export function AppShell({ view: screen, profile, school, mySchools, compareCount, queueCount, onNavigate, onSwitchSchool, children }) {
  // A course page belongs to Classes; the schools list and the review queue to You.
  const view = screen === 'course' ? 'browse' : screen === 'schools' || screen === 'moderate' ? 'you' : screen
  // Only a moderator ever has anything in the queue.
  const counts = { compare: compareCount, you: queueCount }
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/80 backdrop-blur-xl backdrop-saturate-150">
        <div className="wrap flex h-14 items-center justify-between gap-3">
          <button type="button" onClick={() => onNavigate('browse')} className="shrink-0 rounded-xl">
            <Logo />
            <span className="sr-only">Go to classes</span>
          </button>

          <DesktopNav view={view} counts={counts} onNavigate={onNavigate} />

          <div className="flex items-center gap-2">
            <SchoolSwitcher school={school} mySchools={mySchools} onSwitch={onSwitchSchool} onNavigate={onNavigate} />
            <button type="button" onClick={() => onNavigate('you')} className="shrink-0 rounded-full sm:hidden">
              <Avatar profile={profile} size={32} />
              <span className="sr-only">Your profile</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 pb-28 sm:pb-12">{children}</main>

      <TabBar view={view} counts={counts} onNavigate={onNavigate} />
    </div>
  )
}

/**
 * Phone tabs: a capsule of liquid glass floating over the page, with a lens
 * under the open tab that glides to the next one.
 */
function TabBar({ view, counts, onNavigate }) {
  const lens = useLens(view)
  return (
    <nav data-tab-bar aria-label="Main" className="bottom-float fixed inset-x-3 z-30 sm:hidden">
      <div className="relative mx-auto max-w-md">
        <div aria-hidden className="glass absolute inset-0 rounded-full" />
        <div ref={lens.box} className="relative flex items-stretch p-1" style={{ viewTransitionName: 'tab-items' }}>
          <Lens {...lens} />
          {TABS.map((tab) => {
            const TabIcon = tab.icon
            const on = view === tab.id
            return (
              <button
                key={tab.id}
                ref={(el) => (lens.refs.current[tab.id] = el)}
                type="button"
                onClick={() => onNavigate(tab.id)}
                aria-current={on ? 'page' : undefined}
                className={`group relative flex h-[54px] flex-1 flex-col items-center justify-center gap-[3px] rounded-full text-[11px] font-semibold tracking-[0.01em] transition-colors duration-200 ${
                  on ? 'text-brand-ink' : 'text-ink'
                }`}
              >
                <span className="relative grid place-items-center transition-transform duration-200 ease-out group-active:scale-[0.86]">
                  <TabIcon active={on} className="h-6 w-6" />
                  {counts[tab.id] > 0 && (
                    <span
                      key={counts[tab.id]}
                      className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-4 animate-bump items-center justify-center rounded-full bg-brand px-1 text-[9.5px] font-bold text-white"
                    >
                      {counts[tab.id]}
                    </span>
                  )}
                </span>
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>
    </nav>
  )
}

/** Desktop tabs: the same glass capsule and lens, set in the header. */
function DesktopNav({ view, counts, onNavigate }) {
  const lens = useLens(view)
  return (
    <nav aria-label="Main" className="relative hidden sm:block">
      <div aria-hidden className="glass absolute inset-0 rounded-full" />
      <div ref={lens.box} className="relative flex items-center gap-0.5 p-1" style={{ viewTransitionName: 'top-tab-items' }}>
        <Lens {...lens} />
        {TABS.map((tab) => {
          const on = view === tab.id
          return (
            <button
              key={tab.id}
              ref={(el) => (lens.refs.current[tab.id] = el)}
              type="button"
              onClick={() => onNavigate(tab.id)}
              aria-current={on ? 'page' : undefined}
              className={`relative inline-flex items-center rounded-full px-2.5 py-2 text-[14px] font-semibold transition-[color,transform] duration-200 active:scale-[0.96] md:px-3.5 ${
                on ? 'text-brand-ink' : 'text-ink-2 hover:text-ink'
              }`}
            >
              {tab.label}
              {counts[tab.id] > 0 && (
                <span
                  key={counts[tab.id]}
                  className="ml-1.5 inline-flex h-4 min-w-4 animate-bump items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white"
                >
                  {counts[tab.id]}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </nav>
  )
}

/**
 * Keeps the lens under the open tab. It is measured from the tab button itself,
 * so it fits any label and follows the page when the window or font changes.
 * The first placement does not animate; every later one glides, and the lens
 * stretches a little as it goes, the way a drop of liquid would.
 */
function useLens(view) {
  const box = useRef(null)
  const refs = useRef({})
  const blob = useRef(null)
  const [spot, setSpot] = useState(null)
  const [ready, setReady] = useState(false)
  const lastView = useRef(view)

  useLayoutEffect(() => {
    const measure = () => {
      const el = refs.current[view]
      setSpot(el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null)
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || !box.current) return undefined
    const watch = new ResizeObserver(measure)
    watch.observe(box.current)
    for (const el of Object.values(refs.current)) if (el) watch.observe(el)
    return () => watch.disconnect()
  }, [view])

  useEffect(() => {
    if (!spot || ready) return undefined
    const id = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(id)
  }, [spot, ready])

  useEffect(() => {
    if (lastView.current === view) return
    lastView.current = view
    if (!ready || !blob.current?.animate || prefersReducedMotion()) return
    blob.current.animate(
      [
        { transform: 'scale(1, 1)' },
        { transform: 'scale(1.16, 0.88)', offset: 0.3 },
        { transform: 'scale(0.97, 1.03)', offset: 0.68 },
        { transform: 'scale(1, 1)' },
      ],
      { duration: 520, easing: 'ease-out' }
    )
  }, [view, ready])

  return { box, refs, blob, spot, ready }
}

function Lens({ spot, ready, blob }) {
  if (!spot) return null
  return (
    <span
      aria-hidden
      className="lens-glide pointer-events-none absolute left-0 top-0"
      style={{
        width: spot.w,
        height: spot.h,
        transform: `translate(${spot.x}px, ${spot.y}px)`,
        transition: ready ? undefined : 'none',
      }}
    >
      <span ref={blob} className="glass-lens block h-full w-full rounded-full" />
    </span>
  )
}

function SchoolSwitcher({ school, mySchools, onSwitch, onNavigate }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  if (!school) return null

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-2.5 transition-colors hover:border-brand/40"
      >
        <SchoolTile school={school} size={26} />
        <span className="sr-only md:hidden">{school.short}</span>
        <span className="hidden max-w-[9rem] truncate text-[13.5px] font-semibold text-ink md:block">
          {school.short}
        </span>
        <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 text-muted" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 8.5l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 top-11 w-64 origin-top-right overflow-hidden rounded-2xl border border-line bg-raised shadow-lift animate-pop-in">
          <div className="border-b border-line px-4 py-2.5 text-[12.5px] font-semibold text-muted">Your schools</div>
          {mySchools.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setOpen(false)
                onSwitch(s.id)
              }}
              className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-brand-wash ${
                s.id === school.id ? 'bg-brand-wash' : ''
              }`}
            >
              <SchoolTile school={s} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-ink">{s.short}</span>
                <span className="block truncate text-[12px] text-muted">
                  {s.catalog ? `${s.district}` : 'Catalog not added yet'}
                </span>
              </span>
              {s.id === school.id && (
                <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-brand-ink" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M5 10.5l3.5 3.5L15 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              onNavigate('schools')
            }}
            className="w-full border-t border-line px-4 py-3 text-left text-[13.5px] font-semibold text-brand-ink transition-colors hover:bg-brand-wash"
          >
            Add another school
          </button>
        </div>
      )}
    </div>
  )
}

function IconList({ active, className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 22 22" className={className} fill="none" stroke="currentColor" strokeWidth={active ? 2.3 : 1.9}>
      <rect x="3.5" y="3.5" width="6" height="6" rx="1.8" fill={active ? 'currentColor' : 'none'} />
      <rect x="12.5" y="3.5" width="6" height="6" rx="1.8" />
      <rect x="3.5" y="12.5" width="6" height="6" rx="1.8" />
      <rect x="12.5" y="12.5" width="6" height="6" rx="1.8" fill={active ? 'currentColor' : 'none'} />
    </svg>
  )
}

function IconPlan({ active, className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 22 22" className={className} fill="none" stroke="currentColor" strokeWidth={active ? 2.3 : 1.9}>
      <rect x="3.5" y="4.5" width="15" height="13" rx="2.5" fill={active ? 'currentColor' : 'none'} fillOpacity={active ? 0.18 : 0} />
      <path d="M3.5 9h15M8 4.5v13" strokeLinecap="round" />
    </svg>
  )
}

function IconCompare({ active, className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 22 22" className={className} fill="none" stroke="currentColor" strokeWidth={active ? 2.3 : 1.9}>
      <rect x="3" y="4" width="6.5" height="14" rx="2" fill={active ? 'currentColor' : 'none'} />
      <rect x="12.5" y="4" width="6.5" height="9" rx="2" />
    </svg>
  )
}

function IconPen({ active, className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 22 22" className={className} fill="none" stroke="currentColor" strokeWidth={active ? 2.3 : 1.9}>
      <path d="M4 18l1-4 9-9 3 3-9 9-4 1z" strokeLinecap="round" strokeLinejoin="round" fill={active ? 'currentColor' : 'none'} fillOpacity={active ? 0.18 : 0} />
    </svg>
  )
}

function IconPerson({ active, className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 22 22" className={className} fill="none" stroke="currentColor" strokeWidth={active ? 2.3 : 1.9}>
      <circle cx="11" cy="8" r="3.4" fill={active ? 'currentColor' : 'none'} />
      <path d="M4.5 18c1.3-3.2 3.7-4.6 6.5-4.6S16.2 14.8 17.5 18" strokeLinecap="round" />
    </svg>
  )
}
