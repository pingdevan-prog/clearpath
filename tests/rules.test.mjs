// The security rules, tested against the Firestore emulator.
//
// Run with the emulator up:  FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm test
//
// What the rules have to guarantee, and what these tests try to break:
//   - Nothing anyone can read says which account wrote a review.
//   - One review per class per person, and only that person can change it.
//   - The old uid-keyed `reviews` collection is readable only by each author,
//     who can move their own review out of it without losing it.
//
// The same tests run against the final rules and the transition rules that go
// out first, plus a few that only one of the two should pass.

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
  where,
  writeBatch,
} from 'firebase/firestore'
import { denied, emulator, newId } from './emulator.mjs'

const FINAL = process.env.RULES_FINAL || new URL('../firestore.rules', import.meta.url).pathname
const STEP1 = new URL('../rollout/step1.rules', import.meta.url).pathname

const PAGE = 'westlake__0'

function review(over = {}) {
  return {
    courseId: 'ap-biology',
    scores: { difficulty: 7, fun: 8 },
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

/**
 * Post (or replace) a review the way the app does: the public entry and the
 * private claim in one batch. `old` is the id being replaced, if any.
 */
function post(db, uid, { id = newId(), courseId = 'ap-biology', page = PAGE, old, oldPage, entry = {}, claim = {}, extra } = {}) {
  const b = writeBatch(db)
  const reviews = { [id]: review({ courseId, ...entry }) }
  if (old && (oldPage || page) === page) reviews[old] = deleteField()
  b.set(doc(db, 'reviewPages', page), { schoolId: page.split('__')[0], reviews }, { merge: true })
  if (old && oldPage && oldPage !== page) {
    b.set(doc(db, 'reviewPages', oldPage), { reviews: { [old]: deleteField() } }, { merge: true })
  }
  b.set(
    doc(db, 'myReviews', uid),
    { last: courseId, reviews: { [courseId]: { id, page, createdAt: 1795201194821, ...claim } } },
    { merge: true }
  )
  if (extra) extra(b)
  return { id, done: b.commit() }
}

/** Take a review down: the public entry and the private claim, together. */
function drop(db, uid, { id, courseId = 'ap-biology', page = PAGE }) {
  const b = writeBatch(db)
  b.set(doc(db, 'reviewPages', page), { reviews: { [id]: deleteField() } }, { merge: true })
  b.set(doc(db, 'myReviews', uid), { last: courseId, reviews: { [courseId]: deleteField() } }, { merge: true })
  return b.commit()
}

async function entries(db, page = PAGE) {
  const snap = await getDoc(doc(db, 'reviewPages', page))
  return snap.exists() ? snap.data().reviews : {}
}

function suite(name, rulesPath, project) {
  describe(name, () => {
    const emu = emulator(project)
    let alice, bob, eve, anon, owner

    before(async () => {
      await emu.loadRules(rulesPath)
      alice = emu.dbAs('alice')
      bob = emu.dbAs('bob')
      eve = emu.dbAs('eve')
      anon = emu.dbAs(null)
      owner = emu.admin()
    })
    beforeEach(() => emu.clear())
    after(() => emu.close())

    // ------------------------------------------------------------ reading

    test('anyone can read the review pages, signed in or not', async () => {
      await post(alice, 'alice', {}).done
      const snap = await getDocs(query(collection(anon, 'reviewPages'), where('schoolId', '==', 'westlake')))
      assert.equal(snap.size, 1)
      assert.equal(Object.keys(snap.docs[0].data().reviews).length, 1)
    })

    test('a public review carries no account id, timestamp or profile', async () => {
      const { id, done } = post(alice, 'alice', {})
      await done
      const page = (await getDoc(doc(anon, 'reviewPages', PAGE))).data()
      assert.deepEqual(Object.keys(page).sort(), ['reviews', 'schoolId'])
      assert.deepEqual(Object.keys(page.reviews[id]).sort(), [
        'anon', 'author', 'courseId', 'gradeTaken', 'hours', 'note', 'scores', 'tags', 'takeAgain', 'year',
      ])
      assert.ok(!JSON.stringify(page).includes('alice'))
    })

    test('only the owner can read their list of reviews', async () => {
      await post(alice, 'alice', {}).done
      assert.ok((await getDoc(doc(alice, 'myReviews', 'alice'))).exists())
      await denied(getDoc(doc(bob, 'myReviews', 'alice')))
      await denied(getDoc(doc(anon, 'myReviews', 'alice')))
      await denied(getDocs(collection(bob, 'myReviews')))
    })

    test('the owner can read their own list before it exists', async () => {
      const snap = await getDoc(doc(alice, 'myReviews', 'alice'))
      assert.equal(snap.exists(), false)
    })

    test('profiles and plans stay private', async () => {
      await setDoc(doc(alice, 'users', 'alice'), { uid: 'alice', name: 'Alice' })
      await setDoc(doc(alice, 'plans', 'alice__westlake'), { uid: 'alice', schoolId: 'westlake', grades: {} })
      await denied(getDoc(doc(bob, 'users', 'alice')))
      await denied(getDoc(doc(anon, 'plans', 'alice__westlake')))
    })

    // ------------------------------------------------------------ posting

    test('posting needs a sign in', async () => {
      await denied(post(anon, 'alice', {}).done)
    })

    test('a signed in student can post an anonymous review', async () => {
      const { id, done } = post(alice, 'alice', {})
      await done
      const mine = (await getDoc(doc(alice, 'myReviews', 'alice'))).data()
      assert.equal(mine.reviews['ap-biology'].id, id)
      assert.equal((await entries(anon))[id].anon, true)
    })

    test('a signed review carries a name and colour, nothing else', async () => {
      await post(alice, 'alice', { entry: { anon: false, author: { name: 'Alice Ng', color: '#2F7BEA' } } }).done
      await denied(
        post(alice, 'alice', {
          courseId: 'ap-chemistry',
          entry: { anon: false, author: { name: 'Alice Ng', color: '#2F7BEA', uid: 'alice' } },
        }).done
      )
      await denied(
        post(alice, 'alice', {
          courseId: 'ap-chemistry',
          entry: { anon: false, author: { name: 'Alice Ng', color: '#2F7BEA', handle: 'alice' } },
        }).done
      )
    })

    test('an anonymous review cannot carry an author', async () => {
      await denied(post(alice, 'alice', { entry: { anon: true, author: { name: 'Alice Ng', color: '#2F7BEA' } } }).done)
      await denied(post(alice, 'alice', { entry: { anon: false, author: null } }).done)
    })

    test('a review cannot smuggle in extra fields', async () => {
      await denied(post(alice, 'alice', { entry: { uid: 'alice' } }).done)
      await denied(post(alice, 'alice', { entry: { createdAt: Date.now() } }).done)
      await denied(
        post(alice, 'alice', {
          extra: (b) => b.set(doc(alice, 'reviewPages', PAGE), { uid: 'alice' }, { merge: true }),
        }).done
      )
    })

    test('the private claim holds only an id, a page and a time', async () => {
      await denied(post(alice, 'alice', { claim: { name: 'Alice Ng' } }).done)
      await denied(
        post(alice, 'alice', {
          extra: (b) => b.set(doc(alice, 'myReviews', 'alice'), { email: 'a@example.com' }, { merge: true }),
        }).done
      )
    })

    test('scores, notes, tags and the rest are bounded', async () => {
      await denied(post(alice, 'alice', { entry: { scores: { difficulty: 11 } } }).done)
      await denied(post(alice, 'alice', { entry: { scores: { difficulty: 7.5 } } }).done)
      await denied(post(alice, 'alice', { entry: { scores: { teacher: 3 } } }).done)
      await denied(post(alice, 'alice', { entry: { note: 'x'.repeat(401) } }).done)
      await denied(post(alice, 'alice', { entry: { tags: ['x'.repeat(500)] } }).done)
      await denied(post(alice, 'alice', { entry: { tags: Array(13).fill('Fast pace') } }).done)
      await denied(post(alice, 'alice', { entry: { hours: 'x'.repeat(300) } }).done)
      await denied(post(alice, 'alice', { entry: { year: 'x'.repeat(300) } }).done)
      await denied(post(alice, 'alice', { entry: { gradeTaken: 13 } }).done)
      await denied(post(alice, 'alice', { entry: { takeAgain: 'yes' } }).done)
      await denied(post(alice, 'alice', { entry: { anon: false, author: { name: 'x'.repeat(61), color: '#fff' } } }).done)
      // Everything optional really is optional.
      await post(alice, 'alice', { entry: { scores: {}, hours: null, tags: [], note: '', gradeTaken: null, year: null } }).done
    })

    test('the public entry has to be for the class it is claimed under', async () => {
      await denied(post(alice, 'alice', { courseId: 'ap-biology', entry: { courseId: 'ap-chemistry' } }).done)
    })

    test('a page belongs to one school, and its name has a fixed shape', async () => {
      const b = writeBatch(alice)
      const id = newId()
      b.set(doc(alice, 'reviewPages', PAGE), { schoolId: 'lake-travis', reviews: { [id]: review() } })
      b.set(doc(alice, 'myReviews', 'alice'), { last: 'ap-biology', reviews: { 'ap-biology': { id, page: PAGE, createdAt: 1 } } })
      await denied(b.commit())
      await denied(post(alice, 'alice', { page: 'westlake' }).done)
      await denied(post(alice, 'alice', { page: 'westlake__0__x' }).done)
    })

    test('review ids have to look like generated ids', async () => {
      await denied(post(alice, 'alice', { id: 'alice' }).done)
      await denied(post(alice, 'alice', { id: 'alice__ap-biology' }).done)
    })

    test('the public entry cannot be written without the private claim', async () => {
      await denied(
        setDoc(doc(alice, 'reviewPages', PAGE), { schoolId: 'westlake', reviews: { [newId()]: review() } }, { merge: true })
      )
    })

    test('the private claim cannot be written without the public entry', async () => {
      await denied(
        setDoc(doc(alice, 'myReviews', 'alice'), {
          last: 'ap-biology',
          reviews: { 'ap-biology': { id: newId(), page: PAGE, createdAt: 1 } },
        })
      )
    })

    // ---------------------------------------------- one review per class

    test('a second review of the same class is refused', async () => {
      const first = post(alice, 'alice', {})
      await first.done
      // Keeps the old entry and adds another one.
      await denied(post(alice, 'alice', {}).done)
      assert.equal(Object.keys(await entries(anon)).length, 1)
    })

    test('editing replaces the old entry with one under a fresh id', async () => {
      const first = post(alice, 'alice', {})
      await first.done
      const second = post(alice, 'alice', { old: first.id, entry: { anon: false, author: { name: 'Alice Ng', color: '#2F7BEA' } } })
      await second.done
      const list = await entries(anon)
      assert.deepEqual(Object.keys(list), [second.id])
      assert.notEqual(second.id, first.id)
    })

    test('an edit cannot keep the same id', async () => {
      const first = post(alice, 'alice', {})
      await first.done
      await denied(post(alice, 'alice', { id: first.id, entry: { note: 'changed' } }).done)
    })

    test('an edit stays on the page the review is on', async () => {
      const first = post(alice, 'alice', {})
      await first.done
      await denied(post(alice, 'alice', { page: 'westlake__1', old: first.id, oldPage: PAGE }).done)
    })

    test('one person can review many classes', async () => {
      await post(alice, 'alice', { courseId: 'ap-biology' }).done
      await post(alice, 'alice', { courseId: 'ap-chemistry' }).done
      await post(bob, 'bob', { courseId: 'ap-biology' }).done
      assert.equal(Object.keys(await entries(anon)).length, 3)
    })

    test('the same class twice in one batch is refused', async () => {
      const a = newId()
      const b = writeBatch(alice)
      b.set(doc(alice, 'reviewPages', PAGE), { schoolId: 'westlake', reviews: { [a]: review(), [newId()]: review() } }, { merge: true })
      b.set(doc(alice, 'myReviews', 'alice'), { last: 'ap-biology', reviews: { 'ap-biology': { id: a, page: PAGE, createdAt: 1 } } })
      await denied(b.commit())
    })

    // ------------------------------------------- nobody touches yours

    test("claiming someone else's review id is refused", async () => {
      const hers = post(alice, 'alice', {})
      await hers.done
      // Bob points his own claim at Alice's entry and rewrites it.
      const b = writeBatch(bob)
      b.set(doc(bob, 'reviewPages', PAGE), { reviews: { [hers.id]: review({ note: 'hijacked' }) } }, { merge: true })
      b.set(doc(bob, 'myReviews', 'bob'), { last: 'ap-biology', reviews: { 'ap-biology': { id: hers.id, page: PAGE, createdAt: 1 } } })
      await denied(b.commit())
      // Or claims it while posting his own.
      await denied(post(bob, 'bob', { old: hers.id }).done)
      assert.equal((await entries(anon))[hers.id].note, review().note)
    })

    test("pointing your list at someone else's review is refused, even without touching the page", async () => {
      const hers = post(alice, 'alice', {})
      await hers.done
      await denied(
        setDoc(doc(bob, 'myReviews', 'bob'), {
          last: 'ap-biology',
          reviews: { 'ap-biology': { id: hers.id, page: PAGE, createdAt: 1 } },
        })
      )
      // Had that worked, this would take her review down.
      await denied(drop(bob, 'bob', { id: hers.id }))
      assert.ok((await entries(anon))[hers.id])
    })

    test("deleting someone else's review is refused", async () => {
      const hers = post(alice, 'alice', {})
      await hers.done
      await post(bob, 'bob', { courseId: 'ap-chemistry' }).done
      await denied(drop(bob, 'bob', { id: hers.id, courseId: 'ap-chemistry' }))
      await denied(setDoc(doc(bob, 'reviewPages', PAGE), { reviews: { [hers.id]: deleteField() } }, { merge: true }))
      assert.ok((await entries(anon))[hers.id])
    })

    test("deleting your own review cannot take someone else's with it", async () => {
      const hers = post(alice, 'alice', {})
      await hers.done
      const his = post(bob, 'bob', { courseId: 'ap-chemistry' })
      await his.done
      const b = writeBatch(bob)
      b.set(doc(bob, 'reviewPages', PAGE), { reviews: { [his.id]: deleteField(), [hers.id]: deleteField() } }, { merge: true })
      b.set(doc(bob, 'myReviews', 'bob'), { last: 'ap-chemistry', reviews: { 'ap-chemistry': deleteField() } }, { merge: true })
      await denied(b.commit())
      assert.ok((await entries(anon))[hers.id])
    })

    test("editing your own review cannot change or remove someone else's", async () => {
      const hers = post(alice, 'alice', {})
      await hers.done
      const his = post(bob, 'bob', { courseId: 'ap-chemistry' })
      await his.done
      await denied(
        post(bob, 'bob', {
          courseId: 'ap-chemistry',
          old: his.id,
          extra: (b) => b.set(doc(bob, 'reviewPages', PAGE), { reviews: { [hers.id]: deleteField() } }, { merge: true }),
        }).done
      )
      const id = newId()
      const b = writeBatch(bob)
      b.set(
        doc(bob, 'reviewPages', PAGE),
        { reviews: { [id]: review({ courseId: 'ap-chemistry' }), [his.id]: deleteField(), [hers.id]: review({ note: 'hijacked' }) } },
        { merge: true }
      )
      b.set(doc(bob, 'myReviews', 'bob'), { last: 'ap-chemistry', reviews: { 'ap-chemistry': { id, page: PAGE, createdAt: 1 } } }, { merge: true })
      await denied(b.commit())
      assert.equal((await entries(anon))[hers.id].note, review().note)
    })

    test('a write about one class cannot quietly drop the claim on another', async () => {
      const bio = post(alice, 'alice', { courseId: 'ap-biology' })
      await bio.done
      // Posting chemistry while forgetting biology would leave biology unowned,
      // and free to be reviewed a second time.
      await denied(
        post(alice, 'alice', {
          courseId: 'ap-chemistry',
          extra: (b) =>
            b.set(doc(alice, 'myReviews', 'alice'), { reviews: { 'ap-biology': deleteField() } }, { merge: true }),
        }).done
      )
    })

    test("writing to someone else's private list is refused", async () => {
      const hers = post(alice, 'alice', {})
      await hers.done
      await denied(
        setDoc(doc(bob, 'myReviews', 'alice'), { last: 'ap-biology', reviews: { 'ap-biology': deleteField() } }, { merge: true })
      )
      await denied(post(bob, 'alice', { courseId: 'ap-chemistry' }).done)
      // Even alongside a valid post of his own, he cannot plant it in a list,
      // whether that list exists already (Alice) or not yet (Carol).
      for (const victim of ['alice', 'carol']) {
        await denied(
          post(bob, 'bob', {
            courseId: 'ap-chemistry',
            id: 'bbbbbbbbbbbbbbbbbbbb',
            extra: (b) =>
              b.set(
                doc(bob, 'myReviews', victim),
                { last: 'ap-chemistry', reviews: { 'ap-chemistry': { id: 'bbbbbbbbbbbbbbbbbbbb', page: PAGE, createdAt: 1 } } },
                { merge: true }
              ),
          }).done
        )
      }
    })

    test('a review page can never be deleted by a client', async () => {
      await post(alice, 'alice', {}).done
      await denied(deleteDoc(doc(alice, 'reviewPages', PAGE)))
    })

    test('a page cannot be overwritten wholesale', async () => {
      await post(alice, 'alice', {}).done
      const id = newId()
      const b = writeBatch(bob)
      b.set(doc(bob, 'reviewPages', PAGE), { schoolId: 'westlake', reviews: { [id]: review() } })
      b.set(doc(bob, 'myReviews', 'bob'), { last: 'ap-biology', reviews: { 'ap-biology': { id, page: PAGE, createdAt: 1 } } })
      await denied(b.commit())
    })

    // ----------------------------------------------------- deleting

    test('the author can delete their review and then post again', async () => {
      const first = post(alice, 'alice', {})
      await first.done
      await drop(alice, 'alice', { id: first.id })
      assert.deepEqual(await entries(anon), {})
      const mine = (await getDoc(doc(alice, 'myReviews', 'alice'))).data()
      assert.deepEqual(mine.reviews, {})
      await post(alice, 'alice', {}).done
    })

    test('dropping the claim but leaving the review up is refused', async () => {
      const first = post(alice, 'alice', {})
      await first.done
      await denied(
        setDoc(doc(alice, 'myReviews', 'alice'), { last: 'ap-biology', reviews: { 'ap-biology': deleteField() } }, { merge: true })
      )
    })

    test('taking the review down but keeping the claim is refused', async () => {
      const first = post(alice, 'alice', {})
      await first.done
      await denied(setDoc(doc(alice, 'reviewPages', PAGE), { reviews: { [first.id]: deleteField() } }, { merge: true }))
    })

    test('the private list itself cannot be deleted', async () => {
      await post(alice, 'alice', {}).done
      await denied(deleteDoc(doc(alice, 'myReviews', 'alice')))
    })

    test('a claim to a review the site owner already removed can still be dropped', async () => {
      const first = post(alice, 'alice', {})
      await first.done
      await setDoc(doc(owner, 'reviewPages', PAGE), { reviews: { [first.id]: deleteField() } }, { merge: true })
      await setDoc(doc(alice, 'myReviews', 'alice'), { last: 'ap-biology', reviews: { 'ap-biology': deleteField() } }, { merge: true })
    })

    test('a review the site owner removed can be written again', async () => {
      const first = post(alice, 'alice', {})
      await first.done
      await setDoc(doc(owner, 'reviewPages', PAGE), { reviews: { [first.id]: deleteField() } }, { merge: true })
      await post(alice, 'alice', { old: first.id }).done
    })

    // ------------------------------------------------------- limits

    test('a full page refuses new reviews, and the next page takes them', async () => {
      const full = {}
      for (let i = 0; i < 500; i++) full[newId()] = review({ courseId: `c${i}` })
      await setDoc(doc(owner, 'reviewPages', PAGE), { schoolId: 'westlake', reviews: full })
      await denied(post(alice, 'alice', {}).done)
      await post(alice, 'alice', { page: 'westlake__1' }).done
    })

    test('one account is capped at 100 reviews', async () => {
      const claims = {}
      for (let i = 0; i < 100; i++) claims[`c${i}`] = { id: newId(), page: 'westlake__5', createdAt: 1 }
      await setDoc(doc(owner, 'myReviews', 'alice'), { last: 'c0', reviews: claims })
      await denied(post(alice, 'alice', { courseId: 'ap-biology' }).done)
    })

    // ------------------------------------------- the old uid-keyed reviews

    test('old reviews cannot be listed or read by anyone but their author', async () => {
      await setDoc(doc(owner, 'reviews', 'alice__ap-biology'), { ...review(), uid: 'alice', schoolId: 'westlake', createdAt: 1 })
      const mine = await getDocs(query(collection(alice, 'reviews'), where('uid', '==', 'alice')))
      assert.equal(mine.size, 1)
      // Step 1 keeps the old collection public on purpose, so the live site keeps working.
      if (name.startsWith('final')) {
        await denied(getDocs(query(collection(bob, 'reviews'), where('uid', '==', 'alice'))))
        await denied(getDoc(doc(bob, 'reviews', 'alice__ap-biology')))
        await denied(getDocs(query(collection(anon, 'reviews'), where('schoolId', '==', 'westlake'))))
        await denied(getDocs(query(collection(bob, 'reviews'), where('schoolId', '==', 'westlake'))))
        await denied(getDoc(doc(anon, 'reviews', 'alice__ap-biology')))
      }
    })

    test("nobody can delete someone else's old review", async () => {
      await setDoc(doc(owner, 'reviews', 'alice__ap-biology'), { ...review(), uid: 'alice', schoolId: 'westlake', createdAt: 1 })
      await denied(deleteDoc(doc(bob, 'reviews', 'alice__ap-biology')))
      await denied(deleteDoc(doc(anon, 'reviews', 'alice__ap-biology')))
      assert.ok((await getDoc(doc(owner, 'reviews', 'alice__ap-biology'))).exists())
    })

    test('an author can move an old review over in one batch, and only their own', async () => {
      await setDoc(doc(owner, 'reviews', 'alice__ap-biology'), { ...review(), uid: 'alice', schoolId: 'westlake', createdAt: 1 })
      await denied(post(bob, 'bob', { extra: (b) => b.delete(doc(bob, 'reviews', 'alice__ap-biology')) }).done)
      await post(alice, 'alice', { extra: (b) => b.delete(doc(alice, 'reviews', 'alice__ap-biology')) }).done
      assert.equal((await getDocs(query(collection(alice, 'reviews'), where('uid', '==', 'alice')))).size, 0)
      assert.equal(Object.keys(await entries(anon)).length, 1)
    })
  })
}

suite('final rules', FINAL, 'demo-rules-final')
suite('step 1 rules', STEP1, 'demo-rules-step1')

// ------------------------------------------- what only one ruleset allows

describe('the difference between step 1 and the final rules', () => {
  const finalEmu = emulator('demo-diff-final')
  const stepEmu = emulator('demo-diff-step1')
  before(async () => {
    await finalEmu.loadRules(FINAL)
    await stepEmu.loadRules(STEP1)
  })
  beforeEach(async () => {
    await finalEmu.clear()
    await stepEmu.clear()
  })
  after(async () => {
    await finalEmu.close()
    await stepEmu.close()
  })

  // What the site that is live today does, so it keeps working until the new code is out.
  const oldSiteWrite = (db) =>
    setDoc(doc(db, 'reviews', 'alice__ap-biology'), {
      ...review(),
      uid: 'alice',
      schoolId: 'westlake',
      author: null,
      createdAt: 1,
      updatedAt: 1,
    })

  test('step 1 still lets the old site read and post', async () => {
    await oldSiteWrite(stepEmu.dbAs('alice'))
    const snap = await getDocs(query(collection(stepEmu.dbAs(null), 'reviews'), where('schoolId', '==', 'westlake')))
    assert.equal(snap.size, 1)
  })

  test('the final rules shut the old collection for everyone but each author', async () => {
    await denied(oldSiteWrite(finalEmu.dbAs('alice')))
    await setDoc(doc(finalEmu.admin(), 'reviews', 'alice__ap-biology'), { ...review(), uid: 'alice', schoolId: 'westlake' })
    await denied(getDocs(query(collection(finalEmu.dbAs(null), 'reviews'), where('schoolId', '==', 'westlake'))))
  })

  test('both rule files are pure ASCII', () => {
    for (const path of [FINAL, STEP1]) {
      const text = readFileSync(path, 'utf8')
      const bad = [...text].findIndex((ch) => ch.charCodeAt(0) > 127)
      assert.equal(bad, -1, `${path} has a non-ASCII character at offset ${bad}`)
    }
  })

  test('step 1 differs from the final rules only inside the legacy block', () => {
    const strip = (path) =>
      readFileSync(path, 'utf8').replace(/\/\/ >>> legacy[\s\S]*?\/\/ <<< legacy/, '').replace(/^\/\/ STEP 1[^\n]*\n/gm, '')
    assert.equal(strip(STEP1), strip(FINAL))
  })
})
