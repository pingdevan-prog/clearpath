// ---------------------------------------------------------------------------
// The College section's arithmetic: which majors a plan points toward, and a
// rough chance of getting into a college from a GPA and a test score.
//
// The chance starts from the college's real acceptance rate and moves up or down
// with how the student compares to the people who go there. It cannot see
// essays, activities, recommendations or who else applied, so it is kept humble:
// never 0, never 100, and at the most selective colleges even perfect numbers
// only move it a little, because that is how those colleges behave.
// tests/college.test.mjs holds it to Westlake's own published results.
// ---------------------------------------------------------------------------

import { MAJORS } from '../data/majors'
import { HARDER_TRACKS, RATE_BY_TRACK, RATE_FROM_TEXAS, TOP_TEN_PERCENT, UT_AUSTIN } from '../data/collegeRates'

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
const logit = (p) => Math.log(p / (1 - p))
const unlogit = (x) => 1 / (1 + Math.exp(-x))

/** Reads y off a list of [x, y] points, straight lines between them, flat past the ends. */
function along(points, x) {
  if (x <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i]
    if (x <= x1) {
      const [x0, y0] = points[i - 1]
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0)
    }
  }
  return points[points.length - 1][1]
}

// --------------------------------- majors ---------------------------------

const LEVEL_PULL = { AP: 1.4, 'Post AP': 1.4, 'Dual credit': 1.2, Honors: 1.2 }
const ENOUGH = 3 // one class nobody takes by accident, or two that help

/**
 * The majors a set of planned classes points toward, strongest first, each with
 * the classes that say so. Every extra class counts a little less than the one
 * before, so four years of orchestra does not drown out everything else.
 */
export function suggestMajors(courses, limit = 3) {
  return MAJORS.map((major) => {
    const why = courses
      .map((course) => {
        const weight = Math.max(0, ...major.signals.filter(([re]) => re.test(course.name)).map(([, w]) => w))
        return { course, pull: weight * (LEVEL_PULL[course.level] || 1) }
      })
      .filter((x) => x.pull > 0)
      .sort((a, b) => b.pull - a.pull)
    const score = why.reduce((sum, x, i) => sum + x.pull * Math.pow(0.75, i), 0)
    return { major, score, why: why.map((x) => x.course) }
  })
    .filter((s) => s.score >= ENOUGH)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

// -------------------------------- your numbers --------------------------------

// A Westlake transcript reads out of 100, most colleges think out of 4. An
// average in the 90s is mostly As, so it sits close to 4 rather than at
// average / 25.
const HUNDRED_TO_FOUR = [[60, 1], [70, 2], [75, 2.4], [80, 2.85], [85, 3.2], [87, 3.4], [90, 3.62], [93, 3.82], [95, 3.92], [97, 3.98], [99, 4]]
const FOUR_TO_HUNDRED = HUNDRED_TO_FOUR.map(([a, b]) => [b, a])

export const LIMITS = {
  uw: { label: 'Unweighted GPA', ok: (n) => (n > 0 && n <= 4) || (n >= 50 && n <= 100), fix: 'Use a number up to 4.0, or an average out of 100.' },
  w: { label: 'Weighted GPA', ok: (n) => (n > 0 && n <= 6) || (n >= 50 && n <= 115), fix: 'Use a number up to 6.0, or an average like 98.5.' },
  sat: { label: 'SAT', ok: (n) => n >= 400 && n <= 1600 && n % 10 === 0, fix: 'SAT scores run from 400 to 1600, in tens.' },
  act: { label: 'ACT', ok: (n) => n >= 1 && n <= 36 && Number.isInteger(n), fix: 'ACT scores are whole numbers up to 36.' },
}

/** What is wrong with a typed number, or null. Empty is fine: every box is optional. */
export function problemWith(key, text) {
  const t = String(text ?? '').trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && LIMITS[key].ok(n) ? null : LIMITS[key].fix
}

/** Typed text to numbers, leaving out anything empty or impossible. */
export function readNumbers(typed) {
  const out = {}
  for (const key of Object.keys(LIMITS)) {
    const t = String(typed?.[key] ?? '').trim()
    if (t && !problemWith(key, t)) out[key] = Number(t)
  }
  return out
}

/**
 * A GPA as colleges would see it: `gpa` unweighted out of 4, and `bonus`, the
 * average points advanced classes added, where 10 is every class an AP.
 *
 * At Westlake a 4 point number is the transcript's divided by 25 (the school's
 * own instructions), where 10 points for an AP is 0.4. Most other schools add a
 * full point for an AP instead.
 */
export function readGpa({ uw, w }, schoolId) {
  if (uw == null && w == null) return null
  const westlake = schoolId === 'westlake'
  const apStep = westlake ? 0.4 : 1
  const out = { gpa: null, bonus: null }

  if (uw != null) {
    if (uw > 10) out.gpa = along(HUNDRED_TO_FOUR, uw)
    // A Westlake 3.8 could be a 95 average divided by 25, or a plain 3.8. Split the difference.
    else out.gpa = westlake ? (uw + along(HUNDRED_TO_FOUR, uw * 25)) / 2 : uw
  }
  if (w != null) {
    if (w > 10) {
      const plain = uw == null ? Math.min(100, w - 5) : uw > 10 ? uw : along(FOUR_TO_HUNDRED, uw)
      out.gpa ??= along(HUNDRED_TO_FOUR, plain)
      out.bonus = w - plain
    } else {
      const four = uw == null ? null : uw > 10 ? (westlake ? uw / 25 : along(HUNDRED_TO_FOUR, uw)) : uw
      out.gpa ??= westlake ? along(HUNDRED_TO_FOUR, w * 25 - 5) : Math.min(4, w - 0.45)
      out.bonus = four == null ? 5 : ((w - four) / apStep) * 10
    }
    out.bonus = clamp(out.bonus, 0, 10)
  }
  return out
}

/** The average bonus the classes in a plan would add: 10 for AP, 5 for honors. Null until there is enough to go on. */
export function planBonus(courses) {
  if (courses.length < 12) return null
  const points = { AP: 10, 'Post AP': 10, 'Dual credit': 10, Honors: 5 }
  return courses.reduce((sum, c) => sum + (points[c.level] || 0), 0) / courses.length
}

/** Whether a weighted average would have made the top 10% at this school last year. Null if it cannot be told. */
export function topTenPercent({ w }, schoolId) {
  const cut = TOP_TEN_PERCENT[schoolId]
  if (!cut || w == null) return null
  return (w > 10 ? w : w * 25) >= cut
}

// The ACT and College Board's own 2018 table.
const ACT_TO_SAT = [[9, 590], [10, 630], [11, 670], [12, 710], [13, 760], [14, 800], [15, 850], [16, 890], [17, 930], [18, 970], [19, 1010], [20, 1040], [21, 1080], [22, 1110], [23, 1140], [24, 1180], [25, 1210], [26, 1240], [27, 1280], [28, 1310], [29, 1340], [30, 1370], [31, 1400], [32, 1430], [33, 1460], [34, 1500], [35, 1540], [36, 1590]]

// --------------------------------- the chance ---------------------------------

// The unweighted GPA in the middle of a college's class, and how spread out the
// class is. Colleges report GPAs on scales that cannot be compared, so this
// comes from the test scores of the people who go there, or from the acceptance
// rate where a college does not look at tests. (Washington is the check on that
// second line: it takes 39% from out of state and says its middle half had a
// 3.75 to 3.98.)
const GPA_BY_SAT = [[950, 3.1], [1050, 3.28], [1100, 3.37], [1150, 3.46], [1200, 3.55], [1250, 3.63], [1300, 3.7], [1350, 3.77], [1400, 3.83], [1450, 3.88], [1500, 3.92], [1550, 3.95]]
const GPA_BY_RATE = [[0.05, 3.97], [0.1, 3.95], [0.2, 3.92], [0.3, 3.89], [0.4, 3.86], [0.6, 3.7], [0.8, 3.5], [1, 3.3]]
const GPA_SPREAD = [[3.1, 0.42], [3.46, 0.34], [3.7, 0.24], [3.83, 0.16], [3.92, 0.09], [3.95, 0.07]]

/** The rate a chance starts from, and why it may not be the college's headline number. */
export function startingRate(college, major) {
  const track = major?.track
  const byTrack = track && RATE_BY_TRACK[college.id]?.[track]
  if (byTrack) return { rate: byTrack, why: 'major' }
  const harder = !!track && !!HARDER_TRACKS[college.id]?.includes(track)
  const texas = RATE_FROM_TEXAS[college.id]
  return { rate: texas ?? college.admit, why: harder ? 'harder' : texas != null && college.state !== 'TX' ? 'out-of-state' : null }
}

/**
 * Roughly how likely a student is to get into a college for a major, 0 to 1.
 * Null when there is no GPA and no score to go on.
 *
 * `student` is { uw, w, sat, act } plus the school's id and, if known, the bonus
 * their four year plan would add.
 */
export function chanceFor(college, major, student) {
  const { rate, why } = startingRate(college, major)
  if (rate == null) return null
  const gpa = readGpa(student, student.schoolId)
  const sat = Math.max(student.sat ?? 0, student.act != null ? along(ACT_TO_SAT, student.act) : 0) || null
  if (!gpa && !sat) return null

  // A direct-entry major fills with stronger students than the college does.
  const tougher = why === 'major' && rate < college.admit * 0.9 ? 0.35 : 0

  let g = null
  if (gpa) {
    const middle = college.sat ? along(GPA_BY_SAT, (college.sat[0] + college.sat[1]) / 2) : along(GPA_BY_RATE, college.admit)
    const bonus = gpa.bonus ?? student.planBonus ?? 5
    g = clamp((gpa.gpa + (bonus - 5) * 0.02 - middle) / along(GPA_SPREAD, middle), -3.5, 1.2) - tougher
  }

  let t = null
  if (sat && college.sat && college.tests !== 'blind') {
    const z = (score, [low, high], least) => (score - (low + high) / 2) / Math.max(least, (high - low) / 1.35)
    const scores = [z(sat, college.sat, 45)]
    if (student.act != null && college.act) scores.push(z(student.act, college.act, 1.1))
    t = clamp(Math.max(...scores), -3.5, 1.5) - tougher
  }
  if (g == null && t == null) return null

  let fit = g != null && t != null ? (g + t) / 2 : g ?? t
  // Where scores are optional, a low one can simply stay home.
  if (college.tests === 'optional' && g != null) fit = Math.max(fit, g - 0.3)

  // A student in the middle of the class does better than the average applicant,
  // and numbers decide more at colleges that take more people. The low end of
  // both is set by how Westlake students did at thirteen very selective colleges.
  // Half as much of both where a portfolio or an audition does the deciding.
  const say = major?.portfolio || major?.audition ? 0.5 : 1
  const lift = along([[0.05, 0.35], [0.2, 0.3], [0.5, 0.35], [0.8, 0.5]], rate)
  const steep = along([[0.05, 0.62], [0.2, 0.85], [0.5, 1.15], [0.8, 1.3]], rate)
  let chance = unlogit(logit(clamp(rate, 0.005, 0.985)) + say * (lift + steep * fit) - (why === 'harder' ? 0.8 : 0))

  // Texas law, for every Texas public college but UT Austin.
  if (college.state === 'TX' && college.isPublic && college.id !== UT_AUSTIN && topTenPercent(student, student.schoolId)) {
    chance = Math.max(chance, 0.95)
  }
  return clamp(chance, 0.01, 0.95)
}

/** A chance the way it is shown: to the nearest 5 once it is past 20, so it never looks more exact than it is. */
export function roundChance(p) {
  const pct = p * 100
  return pct < 20 ? Math.max(1, Math.round(pct)) : Math.round(pct / 5) * 5
}

// Cool is comfortable, warm is a stretch, the same way round as the class scores.
export const BANDS = [
  { id: 'likely', label: 'Likely', min: 70, tone: '#14A08A' },
  { id: 'target', label: 'Target', min: 30, tone: '#C6A435' },
  { id: 'reach', label: 'Reach', min: 0, tone: '#E6713C' },
]

/** Reach, target or likely. A college that turns away most perfect applicants is a reach for everybody. */
export function bandFor(p, rate) {
  if (rate < 0.15) return BANDS[2]
  return BANDS.find((b) => roundChance(p) >= b.min)
}

/** The college's page on the US Department of Education's College Scorecard. */
export function learnMoreUrl(college) {
  return `https://collegescorecard.ed.gov/school/?${college.id}`
}
