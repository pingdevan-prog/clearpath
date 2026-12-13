// The security rules, tested against the Firestore emulator.
//
// Run with the emulator up:  FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm test
//
// What the rules have to guarantee, and what these tests try to break:
//   - Nobody can put a review up from a browser, or change one. The worker does
//     that, after checking it (worker.test.mjs).
//   - An author can take their own review down, and nobody else's.
//   - Nothing anyone can read says which account wrote a review.
//   - Held reviews and reports are for their author and moderators only.

import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { denied, emulator, newId } from './emulator.mjs'

const RULES = new URL('../firestore.rules', import.meta.url).pathname
const PAGE = 'westlake__0'

const emu = emulator('demo-rules')
let alice, bob, anon, owner

function review(over = {}) {
  return {
    courseId: 'ap-biology',
    scores: { difficulty: 7, workload: 6, fun: 8, value: 9 },
    takeAgain: true,
    hours: '3–5',
    tags: ['Fast pace', 'Hands-on labs'],
    note: 'The labs are the best part.',
    gradeTaken: 11,
    year: '2026–27',
    anon: true,
    author: null,
    ...over,
  }
}

/** A review already up, the way the worker leaves it. */
async function posted(uid, { id = newId(), courseId = 'ap-biology', page = PAGE } = {}) {
  await setDoc(doc(owner, 'reviewPages', page), { schoolId: 'westlake', reviews: { [id]: review({ courseId }) } }, { merge: true })
  await setDoc(
    doc(owner, 'myReviews', uid),
    { last: courseId, reviews: { [courseId]: { id, page, createdAt: 1795201194821 } } },
    { merge: true }
  )
  return id
}

/** Take a review down the way the app does: the page and the private list, together. */
function drop(db, uid, { id, courseId = 'ap-biology', page = PAGE, extra }) {
  const b = writeBatch(db)
  b.set(doc(db, 'reviewPages', page), { schoolId: 'westlake', reviews: { [id]: deleteField() } }, { merge: true })
  b.set(doc(db, 'myReviews', uid), { last: courseId, reviews: { [courseId]: deleteField() } }, { merge: true })
  if (extra) extra(b)
  return b.commit()
}

async function entries(db = anon, page = PAGE) {
  const snap = await getDoc(doc(db, 'reviewPages', page))
  return snap.exists() ? snap.data().reviews : {}
}

before(async () => {
  await emu.loadRules(RULES)
  alice = emu.dbAs('alice')
  bob = emu.dbAs('bob')
  anon = emu.dbAs(null)
  owner = emu.admin()
})
beforeEach(() => emu.clear())
after(() => emu.close())

describe('reading', () => {
  test('anyone can read the review pages, signed in or not', async () => {
    await posted('alice')
    const snap = await getDocs(query(collection(anon, 'reviewPages'), where('schoolId', '==', 'westlake')))
    assert.equal(snap.size, 1)
    assert.equal(Object.keys(snap.docs[0].data().reviews).length, 1)
  })

  test('only the owner can read their list of reviews', async () => {
    await posted('alice')
    assert.ok((await getDoc(doc(alice, 'myReviews', 'alice'))).exists())
    assert.equal((await getDoc(doc(bob, 'myReviews', 'bob'))).exists(), false)
    await denied(getDoc(doc(bob, 'myReviews', 'alice')))
    await denied(getDoc(doc(anon, 'myReviews', 'alice')))
    await denied(getDocs(collection(bob, 'myReviews')))
  })

  test('profiles and plans stay private', async () => {
    await setDoc(doc(alice, 'users', 'alice'), { uid: 'alice', name: 'Alice' })
    await setDoc(doc(alice, 'plans', 'alice__westlake'), { uid: 'alice', schoolId: 'westlake', grades: {} })
    await denied(getDoc(doc(bob, 'users', 'alice')))
    await denied(getDoc(doc(anon, 'plans', 'alice__westlake')))
  })

  test('daily limits are nobody\'s to read or reset', async () => {
    await setDoc(doc(owner, 'limits', 'alice'), { day: '2026-12-13', n: 40 })
    await denied(getDoc(doc(alice, 'limits', 'alice')))
    await denied(setDoc(doc(alice, 'limits', 'alice'), { day: '2026-12-13', n: 0 }))
    await denied(deleteDoc(doc(alice, 'limits', 'alice')))
  })
})

describe('posting from a browser', () => {
  test('a full, well formed post is refused, on a new page or an old one', async () => {
    for (const existing of [false, true]) {
      if (existing) await posted('bob')
      const id = newId()
      const b = writeBatch(alice)
      b.set(doc(alice, 'reviewPages', PAGE), { schoolId: 'westlake', reviews: { [id]: review() } }, { merge: true })
      b.set(doc(alice, 'myReviews', 'alice'), { last: 'ap-biology', reviews: { 'ap-biology': { id, page: PAGE, createdAt: 1 } } }, { merge: true })
      await denied(b.commit())
    }
  })

  test('so is either half of one', async () => {
    const id = await posted('alice')
    await denied(setDoc(doc(alice, 'reviewPages', PAGE), { reviews: { [newId()]: review() } }, { merge: true }))
    await denied(setDoc(doc(alice, 'myReviews', 'alice'), { last: 'x', reviews: { x: { id: newId(), page: PAGE, createdAt: 1 } } }, { merge: true }))
    await denied(setDoc(doc(bob, 'myReviews', 'bob'), { last: 'x', reviews: { x: { id, page: PAGE, createdAt: 1 } } }))
  })

  test('nobody can change a review, not even its author', async () => {
    const id = await posted('alice')
    for (const db of [alice, bob, anon]) {
      await denied(updateDoc(doc(db, 'reviewPages', PAGE), { [`reviews.${id}.note`]: 'changed' }))
    }
    // Nor slip a change in while deleting another of their own.
    const other = await posted('alice', { courseId: 'ap-chemistry' })
    await denied(
      drop(alice, 'alice', {
        id: other,
        courseId: 'ap-chemistry',
        extra: (b) => b.set(doc(alice, 'reviewPages', PAGE), { reviews: { [id]: review({ note: 'changed' }) } }, { merge: true }),
      })
    )
    assert.equal((await entries())[id].note, review().note)
  })
})

describe('deleting', () => {
  test('an author can take their review down', async () => {
    const id = await posted('alice')
    await drop(alice, 'alice', { id })
    assert.deepEqual(await entries(), {})
    assert.deepEqual((await getDoc(doc(alice, 'myReviews', 'alice'))).data().reviews, {})
  })

  test("nobody can take down someone else's", async () => {
    const hers = await posted('alice')
    await posted('bob', { courseId: 'ap-chemistry' })
    await denied(drop(bob, 'bob', { id: hers, courseId: 'ap-chemistry' }))
    await denied(drop(bob, 'bob', { id: hers }))
    await denied(drop(bob, 'alice', { id: hers }))
    await denied(drop(anon, 'alice', { id: hers }))
    await denied(setDoc(doc(bob, 'reviewPages', PAGE), { reviews: { [hers]: deleteField() } }, { merge: true }))
    assert.ok((await entries())[hers])
  })

  test("deleting your own cannot take someone else's with it", async () => {
    const hers = await posted('alice')
    const his = await posted('bob', { courseId: 'ap-chemistry' })
    await denied(
      drop(bob, 'bob', {
        id: his,
        courseId: 'ap-chemistry',
        extra: (b) => b.set(doc(bob, 'reviewPages', PAGE), { reviews: { [hers]: deleteField() } }, { merge: true }),
      })
    )
    assert.ok((await entries())[hers])
  })

  test('the page and the private list have to go together', async () => {
    const id = await posted('alice')
    await denied(setDoc(doc(alice, 'myReviews', 'alice'), { last: 'ap-biology', reviews: { 'ap-biology': deleteField() } }, { merge: true }))
    await denied(setDoc(doc(alice, 'reviewPages', PAGE), { reviews: { [id]: deleteField() } }, { merge: true }))
  })

  test('dropping one class cannot quietly drop another', async () => {
    const id = await posted('alice')
    await posted('alice', { courseId: 'ap-chemistry' })
    await denied(
      drop(alice, 'alice', {
        id,
        extra: (b) => b.set(doc(alice, 'myReviews', 'alice'), { reviews: { 'ap-chemistry': deleteField() } }, { merge: true }),
      })
    )
  })

  test('a review that reports already took off the page can still be dropped', async () => {
    const id = await posted('alice')
    await setDoc(doc(owner, 'reviewPages', PAGE), { reviews: { [id]: deleteField() } }, { merge: true })
    await drop(alice, 'alice', { id })
    assert.deepEqual((await getDoc(doc(alice, 'myReviews', 'alice'))).data().reviews, {})
  })

  test('whole pages and lists cannot be deleted or overwritten', async () => {
    const id = await posted('alice')
    await denied(deleteDoc(doc(alice, 'reviewPages', PAGE)))
    await denied(deleteDoc(doc(alice, 'myReviews', 'alice')))
    await denied(setDoc(doc(alice, 'reviewPages', PAGE), { schoolId: 'westlake', reviews: {} }))
    await denied(drop(alice, 'alice', { id, extra: (b) => b.set(doc(alice, 'reviewPages', PAGE), { schoolId: 'lake-travis' }, { merge: true }) }))
  })
})

describe('moderation', () => {
  const held = { uid: 'alice', schoolId: 'westlake', courseId: 'ap-biology', status: 'waiting', entry: review() }

  beforeEach(async () => {
    await setDoc(doc(owner, 'heldReviews', 'h1'), held)
    await setDoc(doc(owner, 'reports', 'r1'), { open: true, by: { carol: 'fake' } })
    await setDoc(doc(owner, 'admins', 'mod'), { added: true })
  })

  test('an author sees their own held reviews and can throw one away', async () => {
    const mine = await getDocs(query(collection(alice, 'heldReviews'), where('uid', '==', 'alice')))
    assert.equal(mine.size, 1)
    await deleteDoc(doc(alice, 'heldReviews', 'h1'))
  })

  test("nobody else sees them, or who reported what", async () => {
    for (const db of [bob, anon]) {
      await denied(getDoc(doc(db, 'heldReviews', 'h1')))
      await denied(getDocs(collection(db, 'heldReviews')))
      await denied(getDocs(query(collection(db, 'heldReviews'), where('uid', '==', 'alice'))))
      await denied(deleteDoc(doc(db, 'heldReviews', 'h1')))
      await denied(getDocs(query(collection(db, 'reports'), where('open', '==', true))))
    }
    await denied(getDoc(doc(alice, 'reports', 'r1')))
  })

  test('a moderator sees both queues', async () => {
    const mod = emu.dbAs('mod')
    assert.equal((await getDocs(query(collection(mod, 'heldReviews'), where('status', '==', 'waiting')))).size, 1)
    assert.equal((await getDocs(query(collection(mod, 'reports'), where('open', '==', true)))).size, 1)
  })

  test('nobody can approve their own review, forge a report or clear one', async () => {
    await denied(updateDoc(doc(alice, 'heldReviews', 'h1'), { status: 'posted' }))
    await denied(setDoc(doc(alice, 'heldReviews', 'h2'), held))
    await denied(setDoc(doc(alice, 'reports', 'r2'), { open: true, by: { bob: 'fake' } }))
    await denied(deleteDoc(doc(alice, 'reports', 'r1')))
  })

  test('nobody can make themselves a moderator, or see who is', async () => {
    await denied(setDoc(doc(alice, 'admins', 'alice'), { added: true }))
    await denied(getDoc(doc(alice, 'admins', 'mod')))
    await denied(getDocs(collection(alice, 'admins')))
    assert.equal((await getDoc(doc(alice, 'admins', 'alice'))).exists(), false)
  })
})

test('firestore.rules is pure ASCII', () => {
  const text = readFileSync(RULES, 'utf8')
  const bad = [...text].findIndex((ch) => ch.charCodeAt(0) > 127)
  assert.equal(bad, -1, `${RULES} has a non-ASCII character at offset ${bad}`)
})
