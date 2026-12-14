// The College section's arithmetic. No emulator needed:
//   node --test tests/college.test.mjs
import './hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

const { MAJORS, MAJOR_MAP } = await import('../src/data/majors.js')
const { COLLEGE_MAP, TOP_COLLEGES } = await import('../src/data/colleges.js')
const { HARDER_TRACKS, RATE_BY_TRACK, RATE_FROM_TEXAS } = await import('../src/data/collegeRates.js')
const { COURSES } = await import('../src/data/courses.js')
const { bandFor, chanceFor, planBonus, problemWith, readGpa, readNumbers, roundChance, startingRate, suggestMajors, topTenPercent } =
  await import('../src/lib/college.js')

const college = (name) => {
  const found = Object.values(COLLEGE_MAP).find((c) => c.name === name)
  assert.ok(found, `${name} is not in colleges.js`)
  return found
}
const course = (name) => {
  const found = COURSES.find((c) => c.name === name)
  assert.ok(found, `${name} is not in the catalog`)
  return found
}
const at = (name, student, major = 'history') => chanceFor(college(name), MAJOR_MAP[major], { schoolId: 'westlake', ...student })
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not within ${by} of ${b}`)

// ---------------------------------- the data ----------------------------------

test('every major has a full list of 30 different, known colleges', () => {
  assert.deepEqual(Object.keys(TOP_COLLEGES).sort(), MAJORS.map((m) => m.id).sort())
  for (const [major, ids] of Object.entries(TOP_COLLEGES)) {
    assert.equal(ids.length, 30, major)
    assert.equal(new Set(ids).size, 30, `${major} repeats a college`)
    for (const id of ids) assert.ok(COLLEGE_MAP[id], `${major}: ${id}`)
  }
})

test('every college has a name, a place and a real acceptance rate', () => {
  for (const c of Object.values(COLLEGE_MAP)) {
    assert.ok(c.name && c.city && /^[A-Z]{2}$/.test(c.state), JSON.stringify(c))
    assert.ok(c.admit > 0.02 && c.admit <= 1, c.name)
    if (c.sat) assert.ok(c.sat[0] < c.sat[1] && c.sat[0] >= 800 && c.sat[1] <= 1600, c.name)
  }
})

test('the published rates are attached to the colleges they belong to', () => {
  const named = { 228778: 'UT Austin', 228723: 'Texas A&M University', 139755: 'Georgia Tech', 199120: 'UNC Chapel Hill', 234076: 'University of Virginia', 236948: 'University of Washington', 134097: 'Florida State University', 145637: 'University of Illinois', 110635: 'UC Berkeley', 110662: 'UCLA', 110680: 'UC San Diego', 110705: 'UC Santa Barbara', 110644: 'UC Davis', 110653: 'UC Irvine', 243780: 'Purdue University', 211440: 'Carnegie Mellon University', 170976: 'University of Michigan', 163286: 'University of Maryland', 193900: 'New York University', 123961: 'University of Southern California', 190415: 'Cornell University' }
  for (const id of [RATE_FROM_TEXAS, RATE_BY_TRACK, HARDER_TRACKS].flatMap(Object.keys)) {
    assert.equal(COLLEGE_MAP[id]?.name, named[id], id)
  }
  const tracks = new Set(MAJORS.map((m) => m.track))
  for (const t of [...Object.values(RATE_BY_TRACK).flatMap(Object.keys), ...Object.values(HARDER_TRACKS).flat()]) assert.ok(tracks.has(t), t)
})

// -------------------------------- the majors --------------------------------

test('every signal matches a class someone can actually take', () => {
  for (const m of MAJORS) for (const [re] of m.signals) assert.ok(COURSES.some((c) => re.test(c.name)), `${m.id}: ${re}`)
})

test('a plan points toward the majors its electives are about', () => {
  const top = (...names) => suggestMajors(names.map(course))[0]?.major.id
  assert.equal(top('Robotics II', 'AP Physics C', '3D CAD Engineering Design and Presentation', 'AP Calculus BC'), 'mechanical-engineering')
  assert.equal(top('AP Computer Science A', 'Computer Science II', 'AP Cybersecurity'), 'computer-science')
  assert.equal(top('Principles of Health Science', 'Medical Terminology', 'Anatomy and Physiology (Honors)'), 'nursing')
  assert.equal(top('Film 1 - Film Production', 'Film 2 - Advanced Film Production'), 'film')
  assert.equal(top('Chamber Orchestra (Blue)', 'Music Theory AP'), 'music')
  assert.equal(top('Debate I', 'Debate II', 'AP United States Government'), 'political-science')
  assert.equal(top('Accounting', 'Personal Financial Literacy'), 'accounting')
})

test('classes everyone takes suggest nothing', () => {
  const core = ['English I', 'English II', 'Algebra I', 'Geometry', 'Biology I', 'Chemistry I', 'World Geography', 'World History', 'Spanish I', 'Spanish II', 'Health Education']
  assert.deepEqual(suggestMajors(core.map(course)), [])
  assert.deepEqual(suggestMajors([]), [])
})

// -------------------------------- the numbers --------------------------------

test('a GPA reads the same from a Westlake transcript and on a 4 point scale', () => {
  // The school's own example: 93.424 weighted, 87.785 unweighted.
  const g = readGpa({ uw: 87.785, w: 93.424 }, 'westlake')
  near(g.gpa, 3.46, 0.05, 'gpa')
  near(g.bonus, 5.64, 0.01, 'bonus')
  // ...which it also writes as 3.511 and 3.736.
  const four = readGpa({ uw: 3.511, w: 3.736 }, 'westlake')
  near(four.gpa, g.gpa, 0.06, 'gpa out of 4')
  near(four.bonus, g.bonus, 0.1, 'bonus out of 4')
  // Elsewhere an AP is worth a whole point.
  near(readGpa({ uw: 3.9, w: 4.5 }, 'anderson').bonus, 6, 0.01, 'bonus at a 5 point school')
  // One number alone still works.
  near(readGpa({ w: 102.8 }, 'westlake').gpa, 3.98, 0.03, 'weighted alone')
  assert.equal(readGpa({}, 'westlake'), null)
})

test('typed numbers are checked, and bad ones are left out', () => {
  assert.equal(problemWith('uw', ''), null)
  for (const [key, good, bad] of [['uw', '3.85', '4.6'], ['w', '101.4', '30'], ['sat', '1470', '1475'], ['act', '33', '37']]) {
    assert.equal(problemWith(key, good), null, good)
    assert.ok(problemWith(key, bad), bad)
  }
  assert.deepEqual(readNumbers({ uw: '3.9', w: '7', sat: '99', act: '30' }), { uw: 3.9, act: 30 })
  assert.deepEqual(readNumbers(undefined), {})
})

test('a plan full of AP classes counts for more than one without', () => {
  const ap = COURSES.filter((c) => c.level === 'AP').slice(0, 12)
  const regular = COURSES.filter((c) => c.level === 'On-level').slice(0, 12)
  assert.equal(planBonus(ap), 10)
  assert.equal(planBonus(regular), 0)
  assert.equal(planBonus(ap.slice(0, 5)), null)
  assert.ok(at('Duke University', { uw: 97, planBonus: 10 }) > at('Duke University', { uw: 97, planBonus: 0 }))
})

// --------------------------------- the chance ---------------------------------

test('it lands on what really happened to Westlake students', () => {
  // Post Secondary Pathways Report, October 2026: applied and admitted, classes of 2025 and 2026.
  const results = { 'Brown University': [59, 4], 'Columbia University': [52, 7], 'Cornell University': [76, 14], 'Dartmouth College': [42, 4], 'Duke University': [96, 9], 'Harvard University': [70, 2], MIT: [55, 1], 'University of Pennsylvania': [81, 10], 'Princeton University': [57, 3], 'Rice University': [117, 11], 'Stanford University': [87, 7], 'Tufts University': [18, 2], 'Yale University': [60, 1] }
  // The report does not say what applicants' numbers were, so this spreads them
  // from good to the top of the class. The top 10% started at 102.8.
  const applicants = [[92, 98, 1400], [94, 100.5, 1450], [95.5, 102, 1490], [97, 103.5, 1530], [98.5, 105.5, 1560]]
  let applied = 0
  let admitted = 0
  let guessed = 0
  for (const [name, [a, b]] of Object.entries(results)) {
    applied += a
    admitted += b
    guessed += a * (applicants.reduce((sum, [uw, w, sat]) => sum + at(name, { uw, w, sat }), 0) / applicants.length)
  }
  const real = (admitted / applied) * 100
  const ours = (guessed / applied) * 100
  near(ours, real, 2.5, `real ${real.toFixed(1)}%, estimated ${ours.toFixed(1)}%`)
})

test('better numbers never hurt, anywhere', () => {
  const ladder = [[2.6, 1000], [3.0, 1100], [3.4, 1200], [3.6, 1300], [3.8, 1400], [3.9, 1500], [4, 1600]]
  for (const c of Object.values(COLLEGE_MAP)) {
    let last = 0
    for (const [uw, sat] of ladder) {
      const p = chanceFor(c, null, { uw, sat, schoolId: 'anderson' })
      assert.ok(p >= last - 1e-9, `${c.name} fell from ${last} to ${p} at ${uw}`)
      assert.ok(p >= 0.01 && p <= 0.95, `${c.name}: ${p}`)
      last = p
    }
  }
})

test('perfect numbers are still a reach at the most selective colleges', () => {
  for (const name of ['Harvard University', 'Stanford University', 'MIT']) {
    const p = at(name, { uw: 100, w: 106.8, sat: 1600 })
    assert.ok(p < 0.2, `${name}: ${p}`)
    assert.equal(bandFor(p, startingRate(college(name), null).rate).id, 'reach')
  }
})

test('a major that is harder to get into lowers the chance', () => {
  const s = { uw: 96, w: 102, sat: 1500 }
  assert.ok(at('University of Illinois', s, 'computer-science') < at('University of Illinois', s, 'history') / 2)
  assert.ok(at('University of Washington', s, 'computer-science') < 0.1)
  assert.ok(at('UT Austin', s, 'finance') < at('UT Austin', s, 'history'))
})

test('numbers decide less where a portfolio or an audition is judged', () => {
  const gap = (major) => at('University of Southern California', { uw: 99, w: 105, sat: 1560 }, major) - at('University of Southern California', { uw: 88, w: 92, sat: 1300 }, major)
  assert.ok(gap('music') < gap('history') * 0.75, `${gap('music')} against ${gap('history')}`)
})

test('the top 10% gets into Texas public colleges, and UT Austin has its own rule', () => {
  assert.equal(topTenPercent({ w: 103 }, 'westlake'), true)
  assert.equal(topTenPercent({ w: 4.12 }, 'westlake'), true)
  assert.equal(topTenPercent({ w: 101 }, 'westlake'), false)
  assert.equal(topTenPercent({ w: 4.8 }, 'anderson'), null)
  assert.equal(at('Texas A&M University', { w: 103 }), 0.95)
  assert.ok(at('UT Austin', { w: 103 }) < 0.95)
})

test('a low score does not sink anyone where scores are optional or ignored', () => {
  const s = { uw: 96 }
  assert.equal(at('UCLA', { ...s, sat: 900 }), at('UCLA', s))
  const optional = Object.values(COLLEGE_MAP).find((c) => c.tests === 'optional' && c.sat && c.admit < 0.5)
  const without = chanceFor(optional, null, { ...s, schoolId: 'westlake' })
  assert.ok(chanceFor(optional, null, { ...s, sat: 900, schoolId: 'westlake' }) > without * 0.6)
})

test('a chance is never shown as more exact than it is', () => {
  assert.equal(roundChance(0.004), 1)
  assert.equal(roundChance(0.087), 9)
  assert.equal(roundChance(0.43), 45)
  assert.equal(roundChance(0.95), 95)
})

test('nothing to go on means no number', () => {
  assert.equal(at('Duke University', {}), null)
  assert.equal(at('UCLA', { sat: 1500 }), null)
})
