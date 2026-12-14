// ---------------------------------------------------------------------------
// Why a review was stopped, in words. Shared by the app and the worker, so a
// reason the worker can give is always one the app knows how to explain.
//
// `fix` is what the author reads when they can sort it out themselves before
// anything is saved. Reasons without one go straight to a person to check.
// ---------------------------------------------------------------------------

export const REASONS = {
  teacher: {
    label: 'About a teacher',
    fix: 'This reads like it is about a teacher. Reviews here are only about the class, so take that part out.',
  },
  person: {
    label: 'Names a person',
    fix: 'This mentions a person, or something private about one. Take that part out.',
  },
  mismatch: {
    label: 'Answers do not match',
    fix: 'Some of your answers do not match each other. Go back and check your scores and hours.',
  },
  name: {
    label: 'Name does not match the account',
    fix: 'The name on your profile does not match your Google account. Post it as Anonymous, or fix your name on the You tab.',
  },
  vague: {
    label: 'Extreme scores, no reason given',
    fix: 'Every score is at the very top or bottom, but nothing says why. Add a sentence about the class itself, like the tests, the homework or the pace.',
  },
  mean: { label: 'Insulting or inappropriate' },
  joke: { label: 'Looks like a joke' },
  spam: { label: 'Spam or not about the class' },
  other: { label: 'Needs a person to read it' },
  unchecked: { label: 'The AI check was not available' },
  reported: { label: 'Reported by students' },
}

/** What a student can say is wrong with a review. */
export const REPORT_REASONS = [
  { value: 'fake', label: 'Fake or a joke' },
  { value: 'teacher', label: 'About a teacher or a person' },
  { value: 'mean', label: 'Mean or inappropriate' },
  { value: 'other', label: 'Something else' },
]

/** This many different accounts reporting a review hides it until it is checked. */
export const REPORTS_TO_HIDE = 3

export const NOTE_LIMIT = 400

/** Nothing on this list of reasons needs a person yet: the author can fix it all. */
export function canFix(reasons) {
  return reasons.length > 0 && reasons.every((r) => REASONS[r]?.fix)
}

/**
 * Every score at one end or the other, all for the class or all against it.
 * Trolls score this way and so do people who mean it, so it is not a problem by
 * itself. It only means the note has to say why.
 */
export function allExtreme({ scores }) {
  const { difficulty, workload, fun, value } = scores
  return [difficulty, workload, fun, value].every((v) => v <= 2 || v >= 9) && (fun >= 9) === (value >= 9)
}

/**
 * Answers that cannot both be true. Each of these is far more often a slip or a
 * click-through than an opinion, so the author is asked before it posts.
 */
export function answersClash({ scores, hours, takeAgain }) {
  const { workload, fun, value } = scores
  return (
    (workload <= 2 && hours === '5+') ||
    (workload >= 9 && hours === '<1') ||
    (takeAgain && fun <= 2 && value <= 2) ||
    (!takeAgain && fun >= 9 && value >= 9)
  )
}
