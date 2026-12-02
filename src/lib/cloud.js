// ---------------------------------------------------------------------------
// Firestore: the shape of an account in the database, and the live listeners
// that keep this device in step with every other one.
//
//   users/{uid}                  your profile, your schools     (only you can read)
//   reviewPages/{schoolId}__{n}  every review at a school       (anyone can read)
//   myReviews/{uid}              which of those reviews are yours (only you can read)
//   plans/{uid}__{schoolId}      your four year plan            (only you can read)
//
// A public review has a random id and nothing that points back to an account:
// no uid, no timestamp, and no profile unless its author signed it. Reviews
// share a few pages per school instead of one document each, because
// Firestore shows anyone who can read a document when it was created and last
// changed, and one document per review would let a reader line up the
// reviews someone posted in one sitting. firestore.rules explains the rest.
//
// Reviews used to live at reviews/{uid}__{courseId}. adoptLegacyReviews()
// moves a person's old ones over the first time they sign in on this version.
// ---------------------------------------------------------------------------

import { loadFirebase } from './firebase'

/** Reviews per page. firestore.rules enforces the same number. */
export const PAGE_SIZE = 500

/** A random review id: 20 characters, 100 bits, unrelated to who wrote it or when. */
export function newReviewId() {
  const abc = 'abcdefghijklmnopqrstuvwxyz234567'
  const bytes = crypto.getRandomValues(new Uint8Array(20))
  let id = ''
  for (const b of bytes) id += abc[b & 31]
  return id
}

export function pageId(schoolId, n) {
  return `${schoolId}__${n}`
}

function schoolOfPage(page) {
  return page.split('__')[0]
}

export function planId(uid, schoolId) {
  return `${uid}__${schoolId}`
}

/** Strip undefined, which Firestore refuses to store. */
function clean(obj) {
  const out = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v
  }
  return out
}

// ----------------------------------- profile -----------------------------------

export async function watchProfile(uid, cb) {
  const fb = await loadFirebase()
  if (!fb) return () => {}
  const { doc, onSnapshot } = fb.firestore
  return onSnapshot(
    doc(fb.db, 'users', uid),
    (snap) => cb(snap.exists() ? snap.data() : null),
    () => cb(null)
  )
}

export async function saveProfile(uid, data) {
  const fb = await loadFirebase()
  if (!fb) return
  const { doc, setDoc, serverTimestamp } = fb.firestore
  await setDoc(
    doc(fb.db, 'users', uid),
    clean({ ...data, uid, updatedAt: serverTimestamp() }),
    { merge: true }
  )
}

// ----------------------------------- reviews -----------------------------------

/**
 * The public half of a review: exactly the fields firestore.rules allows on a
 * review page. A signed review carries a name and an avatar colour; nothing
 * else from the profile, and nothing at all on an anonymous one.
 */
export function publicEntry(review) {
  const scores = {}
  for (const [k, v] of Object.entries(review.scores || {})) {
    if (typeof v === 'number') scores[k] = v
  }
  const signed = review.anon === false && !!review.author?.name
  return {
    courseId: review.courseId,
    scores,
    takeAgain: review.takeAgain === true,
    hours: review.hours ?? null,
    tags: [...(review.tags || [])],
    note: review.note || '',
    gradeTaken: review.gradeTaken ?? null,
    year: review.year ?? null,
    anon: !signed,
    author: signed ? { name: review.author.name, color: review.author.color ?? null } : null,
  }
}

/** Live view of every review for one school, each with its id and page. */
export async function watchReviews(schoolId, cb) {
  const fb = await loadFirebase()
  if (!fb) return () => {}
  const { collection, onSnapshot, query, where } = fb.firestore
  const q = query(collection(fb.db, 'reviewPages'), where('schoolId', '==', schoolId))
  return onSnapshot(
    q,
    (snap) =>
      cb(
        snap.docs.flatMap((d) =>
          Object.entries(d.data().reviews || {}).map(([id, r]) => ({ ...r, id, page: d.id, schoolId }))
        )
      ),
    (err) => {
      console.warn('[clearpath] could not read reviews:', err.message)
      cb([])
    }
  )
}

/** Live view of which reviews are yours: { courseId: { id, page, createdAt } }. */
export async function watchMyReviews(uid, cb) {
  const fb = await loadFirebase()
  if (!fb) return () => {}
  const { doc, onSnapshot } = fb.firestore
  return onSnapshot(
    doc(fb.db, 'myReviews', uid),
    (snap) => cb(snap.exists() ? snap.data().reviews || {} : {}),
    (err) => {
      console.warn('[clearpath] could not read your reviews:', err.message)
      cb({})
    }
  )
}

/** The first page at this school with room on it. */
async function openPage(fb, schoolId) {
  const { collection, getDocs, query, where } = fb.firestore
  const snap = await getDocs(query(collection(fb.db, 'reviewPages'), where('schoolId', '==', schoolId)))
  const sizes = new Map(snap.docs.map((d) => [d.id, Object.keys(d.data().reviews || {}).length]))
  let n = 0
  while ((sizes.get(pageId(schoolId, n)) ?? 0) >= PAGE_SIZE) n += 1
  return pageId(schoolId, n)
}

/**
 * Post a review, or replace yours for that class. Every save gets a fresh id,
 * so an edit (say, from signed to anonymous) is not the same entry as before.
 * The public entry and your private claim on it go in one batch; the rules
 * refuse either one alone. `legacyId` also deletes an old uid-keyed review in
 * that same batch, so moving it over can never lose it.
 */
export async function saveReview(uid, review, { id = newReviewId(), legacyId = null } = {}) {
  const fb = await loadFirebase()
  if (!fb) return null
  const { deleteField, doc, getDoc, writeBatch } = fb.firestore
  const listRef = doc(fb.db, 'myReviews', uid)
  const mine = (await getDoc(listRef)).data()?.reviews || {}
  const old = mine[review.courseId] || null
  const page = old?.page || (await openPage(fb, review.schoolId))

  const entries = { [id]: publicEntry(review) }
  if (old) entries[old.id] = deleteField()
  const batch = writeBatch(fb.db)
  batch.set(doc(fb.db, 'reviewPages', page), { schoolId: schoolOfPage(page), reviews: entries }, { merge: true })
  batch.set(
    listRef,
    { last: review.courseId, reviews: { [review.courseId]: { id, page, createdAt: review.createdAt || Date.now() } } },
    { merge: true }
  )
  if (legacyId) batch.delete(doc(fb.db, 'reviews', legacyId))
  await batch.commit()
  return id
}

/** Take down your review of one class. */
export async function deleteReview(uid, courseId) {
  const fb = await loadFirebase()
  if (!fb) return
  const { deleteField, doc, getDoc, writeBatch } = fb.firestore
  const listRef = doc(fb.db, 'myReviews', uid)
  const old = (await getDoc(listRef)).data()?.reviews?.[courseId]
  if (!old) return
  const batch = writeBatch(fb.db)
  batch.set(
    doc(fb.db, 'reviewPages', old.page),
    { schoolId: schoolOfPage(old.page), reviews: { [old.id]: deleteField() } },
    { merge: true }
  )
  batch.set(listRef, { last: courseId, reviews: { [courseId]: deleteField() } }, { merge: true })
  await batch.commit()
}

/**
 * Move this person's old reviews (reviews/{uid}__{courseId}, which carried
 * their uid in public) into the review pages, deleting each old copy in the
 * same batch. Where they have since reviewed the class again, the newer
 * review wins and the old copy is simply deleted. Safe to run on every sign
 * in: once nothing is left it costs one empty query.
 */
export async function adoptLegacyReviews(uid) {
  const fb = await loadFirebase()
  if (!fb) return 0
  const { collection, deleteDoc, doc, getDoc, getDocs, query, where } = fb.firestore
  const snap = await getDocs(query(collection(fb.db, 'reviews'), where('uid', '==', uid)))
  let moved = 0
  for (const d of snap.docs) {
    const r = d.data()
    try {
      const claim = (await getDoc(doc(fb.db, 'myReviews', uid))).data()?.reviews?.[r.courseId]
      if (claim && (claim.createdAt || 0) >= (r.createdAt || 0)) {
        await deleteDoc(d.ref)
      } else {
        await saveReview(uid, r, { legacyId: d.id })
        moved += 1
      }
    } catch (err) {
      console.warn('[clearpath] could not move an old review yet:', err.message)
    }
  }
  return moved
}

// ------------------------------------ plan ------------------------------------

export async function watchPlan(uid, schoolId, cb) {
  const fb = await loadFirebase()
  if (!fb) return () => {}
  const { doc, onSnapshot } = fb.firestore
  return onSnapshot(
    doc(fb.db, 'plans', planId(uid, schoolId)),
    (snap) => cb(snap.exists() ? snap.data().grades || null : null),
    () => cb(null)
  )
}

export async function savePlan(uid, schoolId, grades) {
  const fb = await loadFirebase()
  if (!fb) return
  const { doc, setDoc, serverTimestamp } = fb.firestore
  await setDoc(
    doc(fb.db, 'plans', planId(uid, schoolId)),
    clean({ uid, schoolId, grades, updatedAt: serverTimestamp() }),
    { merge: true }
  )
}
