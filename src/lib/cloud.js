// ---------------------------------------------------------------------------
// Firestore: the shape of an account in the database, and the live listeners
// that keep this device in step with every other one.
//
//   users/{uid}                  your profile, your schools     (only you can read)
//   reviewPages/{schoolId}__{n}  every review at a school       (anyone can read)
//   myReviews/{uid}              which of those reviews are yours (only you can read)
//   heldReviews/{id}             waiting for a check            (its author and moderators)
//   reports/{id}                 what readers flagged           (moderators)
//   plans/{uid}__{schoolId}      your four year plan            (only you can read)
//
// Reviews are posted through the worker, which checks them first. The browser
// can only read them and delete its own. See worker/src/reviews.ts.
//
// A public review has a random id and nothing that points back to an account:
// no uid, no timestamp, and no profile unless its author signed it. Reviews
// share a few pages per school instead of one document each, because
// Firestore shows anyone who can read a document when it was created and last
// changed, and one document per review would let a reader line up the
// reviews someone posted in one sitting. firestore.rules explains the rest.
// ---------------------------------------------------------------------------

import { ADVISOR_WORKER_URL } from './advisorConfig'
import { loadFirebase } from './firebase'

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

/** Ask the worker to do something with a review, as the signed-in account. */
async function askWorker(path, body) {
  const fb = await loadFirebase()
  const token = await fb?.authInstance.currentUser?.getIdToken()
  if (!token) throw new Error('Sign in again, then retry.')
  let res
  try {
    res = await fetch(`${ADVISOR_WORKER_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('Could not reach Clearpath. Check your connection and try again.')
  }
  const answer = await res.json().catch(() => null)
  if (!res.ok || !answer) throw new Error(answer?.error || 'That did not go through. Try again in a minute.')
  return answer
}

/**
 * Post a review, or replace yours for that class. Comes back as one of
 *   { status: 'posted', id, page, createdAt, entry }
 *   { status: 'held', id, held }       a person will look at it first
 *   { status: 'fix', reasons }         nothing saved, the author can sort it out
 */
export function postReview(review, { sendAnyway = false } = {}) {
  return askWorker('/review', { ...review, sendAnyway })
}

export function reportReview({ id, page }, reason) {
  return askWorker('/report', { id, page, reason })
}

/** action is 'keep' or 'remove'. Moderators only; the worker checks. */
export function moderateReview(id, action) {
  return askWorker('/moderate', { id, action })
}

/**
 * Take down your review of one class. `heldIds` are your copies of it that are
 * still waiting for a check, which go in the same batch.
 */
export async function deleteReview(uid, courseId, heldIds = []) {
  const fb = await loadFirebase()
  if (!fb) return
  const { deleteField, doc, getDoc, writeBatch } = fb.firestore
  const listRef = doc(fb.db, 'myReviews', uid)
  const old = (await getDoc(listRef)).data()?.reviews?.[courseId]
  const batch = writeBatch(fb.db)
  for (const id of heldIds) batch.delete(doc(fb.db, 'heldReviews', id))
  if (old) {
    batch.set(
      doc(fb.db, 'reviewPages', old.page),
      { schoolId: schoolOfPage(old.page), reviews: { [old.id]: deleteField() } },
      { merge: true }
    )
    batch.set(listRef, { last: courseId, reviews: { [courseId]: deleteField() } }, { merge: true })
  }
  await batch.commit()
}

// --------------------------------- moderation ---------------------------------

export async function deleteHeld(id) {
  const fb = await loadFirebase()
  if (!fb) return
  const { deleteDoc, doc } = fb.firestore
  await deleteDoc(doc(fb.db, 'heldReviews', id))
}

const withIds = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }))

/** Live view of your own reviews that are waiting for a check, or were turned down. */
export async function watchMyHeld(uid, cb) {
  const fb = await loadFirebase()
  if (!fb) return () => {}
  const { collection, onSnapshot, query, where } = fb.firestore
  return onSnapshot(
    query(collection(fb.db, 'heldReviews'), where('uid', '==', uid)),
    (snap) => cb(withIds(snap)),
    () => cb([])
  )
}

export async function isModerator(uid) {
  const fb = await loadFirebase()
  if (!fb) return false
  const { doc, getDoc } = fb.firestore
  return (await getDoc(doc(fb.db, 'admins', uid))).exists()
}

/** Live view of everything waiting for a moderator. */
export async function watchQueue(cb) {
  const fb = await loadFirebase()
  if (!fb) return () => {}
  const { collection, onSnapshot, query, where } = fb.firestore
  const queue = { held: [], reported: [] }
  const watch = (key, q) =>
    onSnapshot(
      q,
      (snap) => {
        queue[key] = withIds(snap)
        cb([...queue.held, ...queue.reported])
      },
      (err) => console.warn('[clearpath] could not read the review queue:', err.message)
    )
  const stops = [
    watch('held', query(collection(fb.db, 'heldReviews'), where('status', '==', 'waiting'))),
    watch('reported', query(collection(fb.db, 'reports'), where('open', '==', true))),
  ]
  return () => stops.forEach((stop) => stop())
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
