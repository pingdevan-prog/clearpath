// The app's own store.js and cloud.js against the Firestore emulator and the
// real rules: posting, editing, deleting, the You tab, moving reviews kept in
// a browser into an account, and moving old uid-keyed reviews out of the way.
//
// Run with the emulator up:  FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm test

import './hooks.mjs'
import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore'
import { emulator, newId } from './emulator.mjs'

const PROJECT = 'demo-store'
const FINAL = new URL('../firestore.rules', import.meta.url).pathname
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
  scores: { difficulty: 7, fun: 8 },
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
    await emu.loadRules(FINAL)
    store.initAuth()
  })
  beforeEach(async () => {
    await shim.setUser(null)
    await emu.clear()
    store.resetEverything()
  })
  after(async () => {
    await shim.setUser(null)
    await emu.close()
  })

  test('posting puts a review on the public page with nothing that names the account', async () => {
    await signInAs('alice')
    const { count } = store.addReview(input())
    assert.equal(count, 1)
    // It shows straight away, before the write has landed.
    assert.equal(store.getMyReviews().length, 1)
    assert.equal(store.getReviews('ap-biology', 'westlake').length, 1)

    const entries = await eventually(async () => {
      const e = await pageEntries()
      return Object.keys(e).length === 1 && e
    }, 'the review to reach the page')
    const [id] = Object.keys(entries)
    assert.match(id, /^[a-z2-7]{20}$/)
    assert.deepEqual(entries[id], {
      courseId: 'ap-biology',
      scores: { difficulty: 7, fun: 8 },
      takeAgain: true,
      hours: '3–5',
      tags: ['Hands-on labs'],
      note: 'The labs are the best part.',
      gradeTaken: 11,
      year: '2026–27',
      anon: true,
      author: null,
    })
    const page = (await getDoc(doc(owner, 'reviewPages', PAGE))).data()
    assert.ok(!JSON.stringify(page).includes('alice'), 'the public page mentions the account')
    assert.deepEqual(Object.keys(page).sort(), ['reviews', 'schoolId'])

    const claim = (await myList('alice'))['ap-biology']
    assert.equal(claim.id, id)
    assert.equal(claim.page, PAGE)
    assert.equal(typeof claim.createdAt, 'number')

    // The You tab still knows it is yours once the listeners have caught up.
    await eventually(() => store.getMyReviews()[0]?.id === id, 'the You tab to show the saved review')
    assert.equal(store.getMyReviews()[0].createdAt, claim.createdAt)
    assert.equal(store.myReviewFor('ap-biology')?.id, id)
  })

  test('a signed review shows a name and colour, and nothing else from the profile', async () => {
    await signInAs('alice')
    store.addReview(input({ anon: false }))
    const entries = await eventually(async () => {
      const e = await pageEntries()
      return Object.keys(e).length === 1 && e
    }, 'the signed review to reach the page')
    assert.deepEqual(Object.values(entries)[0].author, { name: 'Alice Ng', color: '#2F7BEA' })
    assert.equal(Object.values(entries)[0].anon, false)
  })

  test('reviewing the same class again replaces the review under a new id', async () => {
    await signInAs('alice')
    store.addReview(input({ note: 'first' }))
    const first = await eventually(async () => Object.keys(await pageEntries())[0], 'the first review')
    await eventually(() => store.getMyReviews()[0]?.id === first, 'the listener to catch up')

    const before = store.getMyReviews().length
    const { count } = store.addReview(input({ note: 'second', anon: false }))
    assert.equal(count, 1)
    assert.equal(store.getMyReviews().length, before)

    const entries = await eventually(async () => {
      const e = await pageEntries()
      const ids = Object.keys(e)
      return ids.length === 1 && ids[0] !== first && e
    }, 'the edit to replace the review')
    assert.equal(Object.values(entries)[0].note, 'second')
    await eventually(() => store.getMyReviews().length === 1 && store.getMyReviews()[0].note === 'second', 'the You tab to show the edit')
  })

  test('deleting takes the review off the page and out of your list', async () => {
    await signInAs('alice')
    store.addReview(input())
    const id = await eventually(async () => Object.keys(await pageEntries())[0], 'the review')
    await eventually(() => store.getMyReviews()[0]?.id === id, 'the listener to catch up')

    // Writing one unlocks everyone's reviews for a current student (src/lib/gate.js),
    // and deleting the last one locks them again.
    assert.equal(store.reviewsLocked(), false)
    store.deleteReview(id)
    assert.equal(store.getMyReviews().length, 0)
    assert.equal(store.reviewsLocked(), true)
    await eventually(async () => Object.keys(await pageEntries()).length === 0, 'the review to leave the page')
    await eventually(async () => Object.keys(await myList('alice')).length === 0, 'the claim to go')
    // And the class can be reviewed again.
    store.addReview(input())
    await eventually(async () => Object.keys(await pageEntries()).length === 1, 'a fresh review')
  })

  test("other people's reviews show on the class but not in your list", async () => {
    const { schoolId, ...bobs } = input({ note: 'from bob' })
    await setDoc(doc(owner, 'reviewPages', PAGE), { schoolId, reviews: { [newId()]: { ...bobs, author: null } } })
    await signInAs('alice')
    store.addReview(input({ courseId: 'ap-chemistry' }))
    await eventually(() => store.getReviews('ap-biology', 'westlake').length === 1, "Bob's review to load")
    assert.equal(store.getReviews('ap-biology', 'westlake')[0].note, 'from bob')
    assert.deepEqual(store.getMyReviews().map((r) => r.courseId), ['ap-chemistry'])
    assert.equal(store.myReviewFor('ap-biology'), null)
  })

  test('an old uid-keyed review moves over when its author signs in, and the old copy goes', async () => {
    await setDoc(doc(owner, 'reviews', 'alice__business-incubator'), {
      uid: 'alice',
      schoolId: 'westlake',
      courseId: 'business-incubator',
      scores: { difficulty: 6, workload: 5, fun: 9, value: 9 },
      takeAgain: true,
      hours: '1–3',
      tags: ['Lots of projects'],
      note: 'Best class here.',
      gradeTaken: 11,
      year: '2026–27',
      anon: false,
      author: { name: 'Alice Ng', handle: 'alice', color: '#2F7BEA', classYear: 2028, role: null },
      createdAt: 1795201194821,
      updatedAt: 1795201194821,
    })
    await signInAs('alice')
    await eventually(
      async () => (await getDocs(query(collection(owner, 'reviews'), where('uid', '==', 'alice')))).size === 0,
      'the old copy to be deleted'
    )
    const entries = await pageEntries()
    const [id] = Object.keys(entries)
    assert.equal(Object.keys(entries).length, 1)
    assert.equal(entries[id].note, 'Best class here.')
    assert.deepEqual(entries[id].author, { name: 'Alice Ng', color: '#2F7BEA' })
    assert.ok(!JSON.stringify(entries).includes('alice'))
    const claim = (await myList('alice'))['business-incubator']
    assert.equal(claim.id, id)
    assert.equal(claim.createdAt, 1795201194821)
    await eventually(() => store.getMyReviews()[0]?.id === id, 'the You tab to show the moved review')
  })

  test('an old review whose class already has a newer review is dropped, not doubled', async () => {
    await signInAs('alice')
    store.addReview(input({ note: 'newer' }))
    await eventually(async () => Object.keys(await pageEntries()).length === 1, 'the newer review')
    await shim.setUser(null)
    await setDoc(doc(owner, 'reviews', 'alice__ap-biology'), {
      ...input({ note: 'older' }),
      uid: 'alice',
      author: null,
      createdAt: 1,
    })
    await signInAs('alice')
    await eventually(
      async () => (await getDocs(query(collection(owner, 'reviews'), where('uid', '==', 'alice')))).size === 0,
      'the old copy to be deleted'
    )
    const entries = Object.values(await pageEntries())
    assert.deepEqual(entries.map((e) => e.note), ['newer'])
  })

  test('a post the rules refuse is taken back, and nothing is lost', async () => {
    // The rules from before reviews moved into pages (the parent of 6bc13b0) know
    // nothing about reviewPages, so every new post is refused.
    const dir = mkdtempSync(join(tmpdir(), 'clearpath-rules-'))
    const oldRules = join(dir, 'old.rules')
    writeFileSync(oldRules, execFileSync('git', ['show', '6bc13b0~1:firestore.rules'], { cwd: new URL('..', import.meta.url).pathname }))
    await emu.loadRules(oldRules)
    try {
      await setDoc(doc(owner, 'reviews', 'alice__ap-biology'), { ...input(), uid: 'alice', author: null, createdAt: 1 })
      await signInAs('alice')
      store.addReview(input({ courseId: 'ap-chemistry' }))
      assert.equal(store.getMyReviews().length, 1)
      await eventually(() => store.getMyReviews().length === 0, 'the refused post to disappear')
      // Give the move a moment to try and fail; the old review must still be there.
      await new Promise((r) => setTimeout(r, 1000))
      assert.ok((await getDoc(doc(owner, 'reviews', 'alice__ap-biology'))).exists())
    } finally {
      await shim.setUser(null)
      await emu.loadRules(FINAL)
    }
  })

  test('reviews kept in this browser move into the account', async () => {
    // Signed out, the store keeps reviews in the browser.
    store.saveProfile({ name: 'Alice Ng', handle: 'alice', color: '#2F7BEA', role: 'student' })
    store.setActiveSchool('westlake')
    store.addReview(input({ courseId: 'ap-biology' }))
    store.addReview(input({ courseId: 'ap-chemistry', anon: false }))
    await shim.setUser('alice')
    await eventually(() => store.getAuthState() === 'signed-in', 'sign in')
    const carry = store.localCarryOver()
    assert.equal(carry.reviews, 2)
    await store.importLocalData()
    assert.equal(store.localCarryOver(), null)
    const entries = Object.values(await pageEntries())
    assert.deepEqual(entries.map((e) => e.courseId).sort(), ['ap-biology', 'ap-chemistry'])
    assert.deepEqual(entries.find((e) => e.courseId === 'ap-chemistry').author, { name: 'Alice Ng', color: '#2F7BEA' })
    assert.deepEqual(Object.keys(await myList('alice')).sort(), ['ap-biology', 'ap-chemistry'])
  })
})
