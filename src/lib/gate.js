// ---------------------------------------------------------------------------
// Give one to get the rest. A student in high school right now sees how many
// reviews a class has, and nothing any of them say, until they have reviewed a
// class themselves. Devan asked for current students only, not alumni. Parents
// and educators are open too, and so are middle schoolers, who have not taken
// these classes yet.
//
// Screens, sorting and the advisor all read the same stats, so the stats are
// emptied here, once, before anything gets them. A screen that forgets about
// the lock then shows blanks rather than someone's scores.
// ---------------------------------------------------------------------------

import { currentGrade } from './metrics'
import { summarize } from './stats'

/** Only a student who is in high school today has to review before reading. */
export function mustReviewFirst(profile) {
  if (profile?.role && profile.role !== 'student') return false
  const grade = currentGrade(profile)
  return grade != null && grade >= 9 && grade <= 12
}

export function lockStats(stats) {
  return { ...summarize([]), count: stats?.count || 0, locked: true }
}

export function lockAll(statsByCourse) {
  return Object.fromEntries(Object.entries(statsByCourse).map(([id, s]) => [id, lockStats(s)]))
}
