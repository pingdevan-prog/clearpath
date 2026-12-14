// The app's own store.js and cloud.js against the Firestore emulator, the real
// rules and the worker's own code: posting, editing, deleting, the You tab,
// held reviews, reporting, moderating, and moving reviews kept in a browser
// into an account.
//
// Run with the emulator up:  FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm test

import './hooks.mjs'
import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { emulator, newId } from './emulator.mjs'
import { reviewWorker, token } from './worker.mjs'

const PROJECT = 'demo-store'
const RULES = new URL('../firestore.rules', import.meta.url).pathname
const PAGE = 'westlake__0'

// localStorage, as a browser would have it, before the store reads it.
const memory = new Map()
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
}

const shim = await import('./firebase-shim.mjs')
shim.useProject(PROJECT)
const store = await import('../src/lib/store.js')

const emu = emulator(PROJECT)
const owner = emu.admin()
const worker = reviewWorker(PROJECT)
worker.intercept()

/** Wait for something the app does in the background to have happened. */
async function eventually(check, what, ms = 8000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try {
      const value = await check()
      if (value) return value
    } catch (err) {
      last = err
    }
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error(`Timed out waiting for: ${what}${last ? ` (${last.message})` : ''}`)
}

async function pageEntries() {
  const snap = await getDoc(doc(owner, 'reviewPages', PAGE))
  return snap.exists() ? snap.data().reviews : {}
}

async function myList(uid) {
  const snap = await getDoc(doc(owner, 'myReviews', uid))
  return snap.exists() ? snap.data().reviews : {}
}

async function signInAs(uid, profile = { name: 'Alice Ng', handle: 'alice', color: '#2F7BEA', role: 'student', classYear: 2028 }) {
  await shim.setUser(uid)
  await eventually(() => store.getAuthState() === 'signed-in', 'sign in')
  store.saveProfile(profile)
  store.setActiveSchool('westlake')
}

const input = (over = {}) => ({
  schoolId: 'westlake',
  courseId: 'ap-biology',
  scores: { difficulty: 7, workload: 6, fun: 8, value: 9 },
  takeAgain: true,
  hours: '3–5',
  tags: ['Hands-on labs'],
  note: 'The labs are the best part.',
  gradeTaken: 11,
  year: '2026–27',
  anon: true,
  ...over,
})

describe('store and cloud against the emulator', () => {
  before(async () => {
    await emu.loadRules(RULES)
    store.initAuth()
  })
  beforeEach(async () => {
    worker.reset()
    await shim.setUser(null)
    await emu.clear()
    store.resetEverything()
  })
  after(async () => {
    await shim.setUser(null)
    await emu.close()
  })

  test('posting shows the review straight away, and it is yours', async () => {
    await signInAs('alice')
    const answer = await store.addReview(input())
    assert.deepEqual(answer, { status: 'posted', count: 1 })
    // Before any listener has caught up.
    assert.equal(store.getMyReviews().length, 1)
    assert.equal(store.getReviews('ap-biology', 'westlake').length, 1)

    const [id, entry] = Object.entries(await pageEntries())[0]
    assert.equal(store.myReviewFor('ap-biology')?.id, id)
    const { schoolId, ...rest } = input()
    assert.deepEqual(entry, { ...rest, author: null })
    const claim = (await myList('alice'))['ap-biology']
    assert.deepEqual([claim.id, claim.page], [id, PAGE])

    // Still true once they have.
    await new Promise((r) => setTimeout(r, 300))
    assert.equal(store.getMyReviews().length, 1)
    assert.equal(store.getMyReviews()[0].createdAt, claim.createdAt)
  })

  test('a signed review shows a name and colour, and nothing else from the profile', async () => {
    await signInAs('alice')
    await eventually(async () => (await getDoc(doc(owner, 'users', 'alice'))).data()?.name, 'the profile to save')
    await store.addReview(input({ anon: false }))
    const [entry] = Object.values(await pageEntries())
    assert.deepEqual([entry.author, entry.anon], [{ name: 'Alice Ng', color: '#2F7BEA' }, false])
  })

  test('reviewing the same class again replaces the review under a new id', async () => {
    await signInAs('alice')
    await store.addReview(input({ note: 'first' }))
    const [first] = Object.keys(await pageEntries())
    assert.equal((await store.addReview(input({ note: 'second' }))).count, 1)
    assert.deepEqual(store.getMyReviews().map((r) => r.note), ['second'])
    const entries = await pageEntries()
    assert.equal(Object.keys(entries).length, 1)
    assert.ok(!entries[first])
  })

  test('deleting takes the review off the page and out of your list', async () => {
    await signInAs('alice')
    await store.addReview(input())
    // Writing one unlocks everyone's reviews for a current student (src/lib/gate.js),
    // and deleting the last one locks them again.
    await eventually(() => store.reviewsLocked() === false && store.getMyReviews()[0], 'the listeners')
    store.deleteReview(store.getMyReviews()[0].id)
    assert.equal(store.getMyReviews().length, 0)
    assert.equal(store.reviewsLocked(), true)
    await eventually(async () => Object.keys(await pageEntries()).length === 0, 'the review to leave the page')
    await eventually(async () => Object.keys(await myList('alice')).length === 0, 'the claim to go')
    // And the class can be reviewed again.
    await store.addReview(input())
    assert.equal(Object.keys(await pageEntries()).length, 1)
  })

  test("other people's reviews show on the class but not in your list", async () => {
    await setDoc(doc(owner, 'reviewPages', PAGE), { schoolId: 'westlake', reviews: { [newId()]: { ...input({ note: 'from bob' }), author: null } } })
    await signInAs('alice')
    await store.addReview(input({ courseId: 'ap-chemistry' }))
    await eventually(() => store.getReviews('ap-biology', 'westlake').length === 1, "Bob's review to load")
    assert.deepEqual(store.getMyReviews().map((r) => r.courseId), ['ap-chemistry'])
    assert.equal(store.myReviewFor('ap-biology'), null)
  })

  test('a review that could not be sent leaves nothing behind, and says so', async () => {
    await signInAs('alice')
    const real = worker.deps.verify
    worker.deps.verify = async () => null
    try {
      await assert.rejects(store.addReview(input()), /Sign in again/)
    } finally {
      worker.deps.verify = real
    }
    assert.equal(store.getMyReviews().length, 0)
    assert.deepEqual(await pageEntries(), {})
  })

  test('something to fix comes back with the reason, and sending it anyway holds it', async () => {
    await signInAs('alice')
    worker.answer = () => ({ problems: ['teacher'], why: 'x' })
    assert.deepEqual(await store.addReview(input()), { status: 'fix', reasons: ['teacher'] })
    assert.deepEqual(store.getMyHeld(), [])
    assert.equal((await store.addReview(input(), { sendAnyway: true })).status, 'held')
    assert.deepEqual(await pageEntries(), {})
    assert.equal(store.getMyReviews().length, 0)
  })

  test('a held review is yours to see and take back, and opens the reviews meanwhile', async () => {
    await signInAs('alice')
    await eventually(() => store.reviewsLocked(), 'the lock')
    worker.answer = () => ({ problems: ['joke'], why: 'x' })
    await store.addReview(input())
    assert.deepEqual(store.getMyHeld().map((h) => [h.courseId, h.status]), [['ap-biology', 'waiting']])
    assert.equal(store.reviewsLocked(), false)
    await new Promise((r) => setTimeout(r, 300))
    assert.equal(store.getMyHeld().length, 1)

    store.dropHeld(store.getMyHeld()[0].id)
    assert.equal(store.reviewsLocked(), true)
    await new Promise((r) => setTimeout(r, 500))
    assert.equal(store.getMyHeld().length, 0)
  })

  test('deleting a review takes an edit that is still waiting with it', async () => {
    await signInAs('alice')
    await store.addReview(input())
    worker.answer = () => ({ problems: ['joke'], why: 'x' })
    await store.addReview(input({ note: 'edited' }))
    assert.equal(store.getMyReviews().length, 1)
    store.deleteReview(store.getMyReviews()[0].id)
    await eventually(async () => Object.keys(await pageEntries()).length === 0, 'the review to go')
    await new Promise((r) => setTimeout(r, 300))
    assert.equal(store.getMyHeld().length, 0)
    assert.equal(store.getMyReviews().length, 0)
  })

  test('reports reach the moderator, who can settle them', async () => {
    const post = (uid, courseId) => worker.call('/review', token(uid), input({ courseId }))
    await post('bob', 'ap-biology')
    await post('bob', 'ap-chemistry')
    await setDoc(doc(owner, 'admins', 'mod'), { added: true })

    await signInAs('alice')
    await store.addReview(input({ courseId: 'ap-physics-1' }))
    const bobs = await eventually(() => store.getReviews('ap-biology', 'westlake')[0], "Bob's review")
    assert.equal(store.canReport(bobs), true)
    assert.equal(store.canReport(store.getMyReviews()[0]), false, 'not your own')
    await store.reportReview(bobs, 'fake')
    assert.equal(store.hasReported(bobs.id), true)
    assert.equal(store.isModerator(), false)
    assert.deepEqual(store.getQueue(), [])

    worker.answer = () => ({ problems: ['mean'], why: 'x' })
    await worker.call('/review', token('carol'), input({ courseId: 'ap-biology' }))

    await signInAs('mod')
    await eventually(() => store.isModerator() && store.getQueue().length === 2, 'the queue')
    const reported = store.getQueue().find((q) => q.by)
    assert.equal(reported.id, bobs.id)
    assert.equal(reported.entry.note, input().note)
    await store.moderate(reported.id, 'remove')
    await store.moderate(store.getQueue()[0].id, 'remove')
    await new Promise((r) => setTimeout(r, 300))
    assert.deepEqual(store.getQueue(), [])
    assert.deepEqual(Object.values(await pageEntries()).map((e) => e.courseId).sort(), ['ap-chemistry', 'ap-physics-1'])
  })

  test('a removed review shows its author that it was, and locks again if it was the only one', async () => {
    await setDoc(doc(owner, 'admins', 'mod'), { added: true })
    await signInAs('alice')
    worker.answer = () => ({ problems: ['joke'], why: 'x' })
    await store.addReview(input())
    const [{ id }] = store.getMyHeld()
    await worker.call('/moderate', token('mod'), { id, action: 'remove' })
    await eventually(() => store.getMyHeld()[0]?.status === 'declined', 'the news')
    assert.equal(store.reviewsLocked(), true)
    store.dropHeld(id)
    await new Promise((r) => setTimeout(r, 300))
    assert.deepEqual(store.getMyHeld(), [])
  })

  test('reviews kept in this browser move into the account, unfinished ones do not', async () => {
    // Signed out, the store keeps reviews in the browser.
    store.saveProfile({ name: 'Alice Ng', handle: 'alice', color: '#2F7BEA', role: 'student' })
    store.setActiveSchool('westlake')
    await store.addReview(input({ courseId: 'ap-biology' }))
    await store.addReview(input({ courseId: 'ap-chemistry', anon: false }))
    await store.addReview(input({ courseId: 'ap-physics-1', hours: null }))
    await shim.setUser('alice')
    await eventually(() => store.getAuthState() === 'signed-in', 'sign in')
    assert.equal(store.localCarryOver().reviews, 3)
    await store.importLocalData()
    assert.equal(store.localCarryOver(), null)
    const entries = Object.values(await pageEntries())
    assert.deepEqual(entries.map((e) => e.courseId).sort(), ['ap-biology', 'ap-chemistry'])
    assert.deepEqual(Object.keys(await myList('alice')).sort(), ['ap-biology', 'ap-chemistry'])
  })

  test('a GPA and target major stay on the device, per account, and go when you sign out', async () => {
    await signInAs('alice')
    await eventually(async () => (await getDoc(doc(owner, 'users', 'alice'))).data()?.name, 'the profile to save')
    store.saveCollege({ major: 'mechanical-engineering' })
    store.saveCollege({ numbers: { uw: '3.85', w: '102.1', sat: '1470', act: '' } })
    assert.deepEqual(store.getCollege(), {
      major: 'mechanical-engineering',
      numbers: { uw: '3.85', w: '102.1', sat: '1470', act: '' },
    })
    await new Promise((r) => setTimeout(r, 300))
    const cloud = JSON.stringify([
      (await getDoc(doc(owner, 'users', 'alice'))).data(),
      (await getDoc(doc(owner, 'plans', 'alice__westlake'))).data() ?? null,
    ])
    assert.doesNotMatch(cloud, /mechanical|102\.1|1470/)

    // Someone else on the same computer starts with nothing.
    await store.signOut()
    assert.doesNotMatch([...memory.values()].join(), /102\.1/)
    await signInAs('bob', { name: 'Bob Li', handle: 'bob', color: '#2F7BEA', role: 'student', classYear: 2027 })
    assert.deepEqual(store.getCollege(), {})
  })
})
