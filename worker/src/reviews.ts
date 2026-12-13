// ---------------------------------------------------------------------------
// Posting, reporting and moderating reviews.
//
// Browsers cannot write a review themselves: firestore.rules only lets an
// author delete. Every review comes through here, so the checks cannot be
// skipped by someone poking at the database.
//
//   POST /review    post one, get told what to fix, or have it held
//   POST /report    say something is wrong with a review
//   POST /moderate  keep or remove a held or reported review (moderators only)
//
//   heldReviews/{id}  a review waiting for a person, or one that was turned down
//   reports/{id}      who reported a public review, and why
//   pageFill/{school} which page new reviews go on, and how many it has had
//   limits/{uid}      how many times an account has posted or reported today
//   admins/{uid}      exists for each moderator; made by hand in the console
//
// A public review still has a random id and nothing that says who wrote it.
// The author's account is only on held reviews, which only they and a
// moderator can read. See cloud.js and firestore.rules for the rest.
// ---------------------------------------------------------------------------

import { COURSE_MAP } from '../../src/data/courses.js'
import { COURSE_TAGS, FACTORS, missingAnswers } from '../../src/lib/metrics.js'
import { NOTE_LIMIT, REPORTS_TO_HIDE, REPORT_REASONS, canFix } from '../../src/lib/moderation.js'
import type { Caller } from './auth.ts'
import { checkReview, readNote } from './check.ts'
import type { AskModel } from './check.ts'
import { fieldPath } from './firestore.ts'
import type { Firestore, Write } from './firestore.ts'

export interface Deps {
  db: Firestore
  verify: (token: string) => Promise<Caller | null>
  ask: AskModel
}

const PAGE_SIZE = 500
const MAX_REVIEWS = 100
const MAX_A_DAY = 40
// Schools with a catalog, and the classes in it.
const CATALOGS: Record<string, Record<string, any>> = { westlake: COURSE_MAP }

const ID = /^[a-z2-7]{20}$/
const PAGE = /^[a-z0-9-]{1,60}__[0-9]{1,2}$/

/** An answer for the person using the app, with the status to send it on. */
class Refusal extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function handleReviews(
  path: string,
  request: Request,
  deps: Deps
): Promise<{ status: number; body: unknown }> {
  try {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '')
    const caller = token ? await deps.verify(token) : null
    if (!caller) throw new Refusal(401, 'signed_out', 'Sign in again, then retry.')
    const body: any = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') throw new Refusal(400, 'bad_request', 'Body must be JSON.')

    if (path === '/review') return { status: 200, body: await submit(deps, caller, body) }
    if (path === '/report') return { status: 200, body: await report(deps, caller, body) }
    if (path === '/moderate') return { status: 200, body: await moderate(deps, caller, body) }
    throw new Refusal(404, 'not_found', 'No such address.')
  } catch (err) {
    if (err instanceof Refusal) return { status: err.status, body: { code: err.code, error: err.message } }
    console.error('reviews:', (err as Error)?.message)
    return { status: 500, body: { code: 'failed', error: 'That did not go through. Try again in a minute.' } }
  }
}

// ----------------------------------- posting -----------------------------------

/** 20 characters, 100 bits, unrelated to who wrote it or when. */
export function newReviewId() {
  const abc = 'abcdefghijklmnopqrstuvwxyz234567'
  return [...crypto.getRandomValues(new Uint8Array(20))].map((b) => abc[b & 31]).join('')
}

/** The public half of a review, rebuilt from scratch so nothing extra gets through. */
function readEntry(input: any, profile: any) {
  const bad = (what: string) => new Refusal(400, 'bad_review', `That review is not complete: ${what}.`)
  if (!Object.hasOwn(CATALOGS, input.schoolId) || !Object.hasOwn(CATALOGS[input.schoolId], input.courseId)) {
    throw bad('unknown class')
  }
  const missing = missingAnswers(input)
  if (missing.length) throw bad(`still to answer, ${missing.map((m: any) => m.label).join(', ')}`)

  const scores: Record<string, number> = {}
  for (const f of FACTORS) {
    const v = input.scores[f.key]
    if (!Number.isInteger(v) || v < 1 || v > 10) throw bad(f.label)
    scores[f.key] = v
  }
  const tags = Array.isArray(input.tags) ? COURSE_TAGS.filter((t: string) => input.tags.includes(t)) : []
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (note.length > NOTE_LIMIT) throw bad('the note is too long')
  const signed = input.anon === false && typeof profile?.name === 'string' && !!profile.name.trim()
  return {
    courseId: input.courseId as string,
    scores,
    takeAgain: input.takeAgain as boolean,
    hours: input.hours as string,
    tags,
    note,
    gradeTaken: [9, 10, 11, 12].includes(input.gradeTaken) ? input.gradeTaken : null,
    year: /^\d{4}–\d{2}$/.test(input.year) ? input.year : null,
    anon: !signed,
    // The name comes from the saved profile, not from the request.
    author: signed
      ? { name: profile.name.trim().slice(0, 60), color: typeof profile.color === 'string' ? profile.color.slice(0, 32) : null }
      : null,
  }
}

async function submit(deps: Deps, caller: Caller, input: any) {
  const { db, ask } = deps
  const profile = input.anon === false ? await db.get(`users/${caller.uid}`) : null
  const entry = readEntry(input, profile)
  await countToday(db, caller.uid)

  const verdict = await checkReview(entry, CATALOGS[input.schoolId][entry.courseId].name, caller.name, ask)
  // Something only the author can put right, so nothing is saved yet. They can
  // still send it as it is, and then a person decides.
  if (canFix(verdict.reasons) && input.sendAnyway !== true) return { status: 'fix', reasons: verdict.reasons }

  const id = newReviewId()
  const createdAt = Date.now()
  if (!verdict.reasons.length) {
    const page = await publish(db, { id, uid: caller.uid, schoolId: input.schoolId, entry, createdAt })
    return { status: 'posted', id, page, createdAt, entry }
  }

  const held = {
    uid: caller.uid,
    schoolId: input.schoolId,
    courseId: entry.courseId,
    entry,
    status: 'waiting',
    source: 'check',
    reasons: verdict.reasons,
    why: verdict.why,
    needsCheck: verdict.reasons.includes('unchecked'),
    createdAt,
  }
  await db.transact(async (tx) => {
    const earlier = await db.where('heldReviews', { uid: caller.uid, courseId: entry.courseId }, { tx })
    // One waiting review per class. One that readers reported stays in the
    // queue, or writing a new one would be a way to make the reports go away.
    const writes = earlier.filter((h) => h.data.source === 'check' || h.data.status === 'declined').map((h) => db.del(`heldReviews/${h.id}`))
    return { writes: [...writes, db.set(`heldReviews/${id}`, held)], result: null }
  })
  return { status: 'held', id, held: { ...held, uid: undefined } }
}

async function countToday(db: Firestore, uid: string) {
  const day = new Date().toISOString().slice(0, 10)
  const seen = await db.get(`limits/${uid}`)
  const n = seen?.day === day ? seen.n : 0
  if (n >= MAX_A_DAY) throw new Refusal(429, 'too_many', 'That is a lot for one day. Come back tomorrow.')
  await db.commit([db.set(`limits/${uid}`, { day, n: n + 1 })])
}

const onPage = (id: string) => fieldPath('reviews', id)

/**
 * Put a review on a public page, replacing the author's earlier one for that
 * class. One that was held only goes up if it is still held: its author may
 * have deleted it while it waited.
 */
async function publish(
  db: Firestore,
  { id, uid, schoolId, entry, createdAt }: { id: string; uid: string; schoolId: string; entry: any; createdAt: number },
  { fromHeld = false } = {}
): Promise<string | null> {
  return db.transact(async (tx) => {
    const claims = (await db.get(`myReviews/${uid}`, tx))?.reviews || {}
    const held = await db.where('heldReviews', { uid, courseId: entry.courseId }, { tx })
    if (fromHeld && !held.some((h) => h.id === id)) return { writes: [], result: null }
    const old = claims[entry.courseId]
    if (!old && Object.keys(claims).length >= MAX_REVIEWS) {
      throw new Refusal(409, 'too_many', `One account can hold ${MAX_REVIEWS} reviews.`)
    }
    // An edit stays on its page. A new review goes on the page being filled,
    // counted here so a post never has to load every review at the school.
    // Deletes are not counted back, so a page can close a little early.
    let page = old?.page
    const fill: Write[] = []
    if (!page) {
      const at = (await db.get(`pageFill/${schoolId}`, tx)) || { page: 0, n: 0 }
      const now = at.n >= PAGE_SIZE ? { page: at.page + 1, n: 1 } : { page: at.page, n: at.n + 1 }
      page = `${schoolId}__${now.page}`
      fill.push(db.set(`pageFill/${schoolId}`, now))
    }
    const replaces = old && old.id !== id ? old.id : null
    const writes: Write[] = [
      ...fill,
      db.set(`reviewPages/${page}`, { schoolId, reviews: { [id]: entry } }, [
        'schoolId',
        onPage(id),
        ...(replaces ? [onPage(replaces)] : []),
      ]),
      db.set(
        `myReviews/${uid}`,
        { last: entry.courseId, reviews: { [entry.courseId]: { id, page, createdAt } } },
        ['last', fieldPath('reviews', entry.courseId)]
      ),
      ...held.map((h) => db.del(`heldReviews/${h.id}`)),
      ...(replaces ? [db.del(`reports/${replaces}`)] : []),
    ]
    return { writes, result: page }
  })
}

// ---------------------------------- reporting ----------------------------------

/** Who wrote a public review. Only their own private list says so. */
async function authorOf(db: Firestore, id: string, courseId: string, tx: string) {
  const [doc] = await db.where('myReviews', { [fieldPath('reviews', courseId, 'id')]: id }, { limit: 1, tx })
  return doc?.id ?? null
}

async function report(deps: Deps, caller: Caller, input: any) {
  const { db } = deps
  const { id, page, reason } = input
  if (!ID.test(id) || !PAGE.test(page) || !REPORT_REASONS.some((r: any) => r.value === reason)) {
    throw new Refusal(400, 'bad_request', 'That report is missing something.')
  }
  await countToday(db, caller.uid)
  return db.transact(async (tx) => {
    const pageDoc = await db.get(`reviewPages/${page}`, tx, ['schoolId', onPage(id)])
    const entry = pageDoc?.reviews?.[id]
    // Already gone, which is what the reporter wanted.
    if (!entry) return { writes: [], result: { status: 'thanks' } }
    const uid = await authorOf(db, id, entry.courseId, tx)
    if (uid === caller.uid) throw new Refusal(400, 'own_review', 'This one is yours. You can delete it on the You tab.')

    const before = await db.get(`reports/${id}`, tx)
    const by = { ...(before?.by || {}), [caller.uid]: reason }
    const record = { schoolId: pageDoc.schoolId, courseId: entry.courseId, page, entry, by, cleared: !!before?.cleared }
    // Once a moderator has said a review is fine, more reports do not hide it.
    if (record.cleared || Object.keys(by).length < REPORTS_TO_HIDE) {
      return { writes: [db.set(`reports/${id}`, { ...record, open: !record.cleared })], result: { status: 'thanks' } }
    }
    const held = {
      uid,
      schoolId: pageDoc.schoolId,
      courseId: entry.courseId,
      page,
      entry,
      status: 'waiting',
      source: 'reports',
      reasons: ['reported'],
      why: '',
      reportedAs: [...new Set(Object.values(by))],
      needsCheck: false,
      createdAt: Date.now(),
    }
    return {
      writes: [
        db.set(`reviewPages/${page}`, {}, [onPage(id)]),
        db.set(`heldReviews/${id}`, held),
        db.set(`reports/${id}`, { ...record, open: false }),
      ],
      result: { status: 'thanks' },
    }
  })
}

// --------------------------------- moderating ---------------------------------

async function moderate(deps: Deps, caller: Caller, input: any) {
  const { db } = deps
  if (!(await db.get(`admins/${caller.uid}`))) throw new Refusal(403, 'not_moderator', 'Only a moderator can do that.')
  const { id, action } = input
  if (!ID.test(id) || !['keep', 'remove'].includes(action)) throw new Refusal(400, 'bad_request', 'Unknown action.')

  const held = await db.get(`heldReviews/${id}`)
  if (held?.status === 'waiting') {
    if (action === 'remove') await turnDown(db, id, held)
    else if (held.source === 'check') await publish(db, { ...held, id }, { fromHeld: true })
    else await restore(db, id)
    return { status: 'done' }
  }
  const reported = await db.get(`reports/${id}`)
  if (reported?.open) {
    if (action === 'remove') await takeDown(db, id, reported)
    else await db.commit([db.set(`reports/${id}`, { open: false, cleared: true }, ['open', 'cleared'])])
  }
  // Nothing left to decide: the author deleted it, or someone got here first.
  return { status: 'done' }
}

/** The claim on a removed review goes too, so the author can write another. */
async function dropClaim(db: Firestore, uid: string | null, courseId: string, id: string, tx: string): Promise<Write[]> {
  if (!uid) return []
  const claim = (await db.get(`myReviews/${uid}`, tx))?.reviews?.[courseId]
  return claim?.id === id ? [db.set(`myReviews/${uid}`, {}, [fieldPath('reviews', courseId)])] : []
}

/** Say no to a held review. The author keeps seeing it, marked as not posted. */
function turnDown(db: Firestore, id: string, held: any) {
  return db.transact(async (tx) => ({
    writes: [
      held.uid ? db.set(`heldReviews/${id}`, { status: 'declined' }, ['status']) : db.del(`heldReviews/${id}`),
      db.del(`reports/${id}`),
      ...(await dropClaim(db, held.uid, held.courseId, id, tx)),
    ],
    result: null,
  }))
}

/** Put a review that reports had hidden back where it was, for good. */
function restore(db: Firestore, id: string) {
  return db.transact(async (tx) => {
    const held = await db.get(`heldReviews/${id}`, tx)
    if (!held) return { writes: [], result: null }
    const claim = held.uid ? (await db.get(`myReviews/${held.uid}`, tx))?.reviews?.[held.courseId] : null
    // The author has posted a newer review of this class since: that one stands.
    const superseded = held.uid && claim?.id !== id
    return {
      writes: [
        db.del(`heldReviews/${id}`),
        db.set(`reports/${id}`, { open: false, cleared: true }, ['open', 'cleared']),
        ...(superseded ? [] : [db.set(`reviewPages/${held.page}`, { schoolId: held.schoolId, reviews: { [id]: held.entry } }, ['schoolId', onPage(id)])]),
      ],
      result: null,
    }
  })
}

/** Remove a reported review that is still public. */
function takeDown(db: Firestore, id: string, reported: any) {
  return db.transact(async (tx) => {
    const entry = (await db.get(`reviewPages/${reported.page}`, tx, [onPage(id)]))?.reviews?.[id]
    if (!entry) return { writes: [db.del(`reports/${id}`)], result: null }
    const uid = await authorOf(db, id, entry.courseId, tx)
    return {
      writes: [
        db.set(`reviewPages/${reported.page}`, {}, [onPage(id)]),
        db.del(`reports/${id}`),
        ...(uid
          ? [
              db.set(`heldReviews/${id}`, {
                uid,
                schoolId: reported.schoolId,
                courseId: entry.courseId,
                page: reported.page,
                entry,
                status: 'declined',
                source: 'reports',
                reasons: ['reported'],
                why: '',
                needsCheck: false,
                createdAt: Date.now(),
              }),
            ]
          : []),
        ...(await dropClaim(db, uid, entry.courseId, id, tx)),
      ],
      result: null,
    }
  })
}

// ---------------------------------- hourly run ----------------------------------

/** Read the reviews the AI could not get to when they were written. */
export async function recheck({ db, ask }: Pick<Deps, 'db' | 'ask'>) {
  for (const { id, data } of await db.where('heldReviews', { needsCheck: true, status: 'waiting' }, { limit: 20 })) {
    const note = await readNote(data.entry, CATALOGS[data.schoolId]?.[data.courseId]?.name || data.courseId, ask)
    // Still not answering. The rest can wait for the next run as well.
    if (note.reasons.includes('unchecked')) return
    const reasons = [...new Set([...data.reasons.filter((r: string) => r !== 'unchecked'), ...note.reasons])]
    if (reasons.length) {
      await db.commit([
        db.set(`heldReviews/${id}`, { reasons, why: note.why, needsCheck: false }, ['reasons', 'why', 'needsCheck']),
      ])
    } else {
      await publish(db, { ...data, id } as any, { fromHeld: true })
    }
  }
}
