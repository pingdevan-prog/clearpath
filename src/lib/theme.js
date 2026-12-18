// ---------------------------------------------------------------------------
// Light, dark, or auto (whatever the phone or computer is set to, which many
// switch at sunset). Saved on this device only, like a browser setting, so
// signing out or starting over leaves it alone.
//
// index.html has a copy of applyTheme's first lines in <head>, so the saved
// choice is on the page before anything is drawn. Keep the two in step.
// ---------------------------------------------------------------------------

export const THEME_KEY = 'clearpath.theme.v1'
export const THEMES = ['light', 'dark', 'auto']

const COLOURS = { light: '#F4F5F9', dark: '#0A0B15' }

const deviceDark = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches

/** The colours to show for a choice. Anything unknown counts as auto. */
export function resolveTheme(choice, darkDevice) {
  if (choice === 'light' || choice === 'dark') return choice
  return darkDevice ? 'dark' : 'light'
}

export function getTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return THEMES.includes(saved) ? saved : 'auto'
  } catch {
    return 'auto'
  }
}

export function applyTheme(choice = getTheme()) {
  const mode = resolveTheme(choice, deviceDark())
  document.documentElement.dataset.theme = mode
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLOURS[mode])
}

export function setTheme(choice) {
  try {
    if (choice === 'auto') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, choice)
  } catch {
    /* private browsing: it still changes, it just is not remembered */
  }
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  // A soft cross-fade where the browser can, instead of a hard flash.
  if (document.startViewTransition && !reduce) document.startViewTransition(() => applyTheme(choice))
  else applyTheme(choice)
}

/** On auto, follow the device when it switches, at sunset for example. */
export function followDevice() {
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (getTheme() === 'auto') applyTheme('auto')
  })
}
