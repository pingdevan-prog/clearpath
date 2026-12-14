// ---------------------------------------------------------------------------
// The only place the app touches stored data.
//
// Two backends, one API. Signed in with Google, everything lives in Firestore
// and follows you to any device. Not signed in — or Firebase not configured at
// all — everything stays in this browser, exactly as it did before accounts.
//
// Every getter here is synchronous on purpose: the cloud listeners keep an
// in-memory copy up to date and call emit(), so components stay simple and
// never deal with promises or loading spinners for data they already have.
// ---------------------------------------------------------------------------

import { COURSES, COURSE_MAP } from '../data/courses'
import { SCHOOLS, SCHOOL_MAP } from '../data/schools'
import { buildSampleReviews } from '../data/sampleReviews'
import { summarize } from './stats'
import { missingAnswers, profileClassYear } from './metrics'
import { HAS_FIREBASE, onAuth, signInWithGoogle, signOutOfGoogle } from './firebase'
import * as cloud from './cloud'

const KEY = {
  profile: 'clearpath.profile.v1',
  schools: 'clearpath.schools.v1',
  active: 'clearpath.active.v1',
  reviews: 'clearpath.reviews.v1',
  compare: 'clearpath.compare.v1',
  samples: 'clearpath.samples.v1',
  plan: 'clearpath.plan.v1',
  migrated: 'clearpath.migrated.v1',
  reported: 'clearpath.reported.v1',
  college: 'clearpath.college.v1',
  planOpen: 'clearpath.planOpen.v1',
}

const listeners = new Set()

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    if (raw == null) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private browsing or a full quota. The session still works in memory.
  }
}

// ------------------------------- local state -------------------------------

let profile = read(KEY.profile, null)
let mySchools = read(KEY.schools, [])
let activeSchool = read(KEY.active, null)
let reviews = read(KEY.reviews, [])
let compare = read(KEY.compare, [])
let samplesOn = read(KEY.samples, false)
let plans = read(KEY.plan, {})
let migrationDone = read(KEY.migrated, false)
let reported = read(KEY.reported, []) // ids of reviews reported from this browser
let college = read(KEY.college, {}) // { [who]: { major, numbers } }, this device only
let planOpen = read(KEY.planOpen, null) // which dropdown on the Plan tab is open

// ------------------------------- cloud state -------------------------------

let authState = HAS_FIREBASE ? 'loading' : 'local'
let authUser = null
let cloudProfile = null
let cloudReviews = []
let cloudReviewsReady = false // false until the first answer arrives
// Which reviews are yours, from your private list: { courseId: { id, page, createdAt } }.
// null until the first answer arrives.
let cloudMine = null
// What the listeners last said, to fall back to if a write is refused.
let seenReviews = []
let seenMine = null
let seenHeld = null
// Your reviews that are waiting for a check, or were not posted. null until loaded.
let cloudHeld = null
let moderator = false
let queue = []
let cloudPlan = null
let userUnsubs = []
let schoolUnsubs = []
let attachedSchool = undefined
let authStarted = false

const signedIn = () => authState === 'signed-in' && !!authUser

function emit() {
  for (const fn of listeners) fn()
}

export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// ----------------------------------- auth -----------------------------------

export function getAuthState() {
  return authState
}

export function getAuthUser() {
  return authUser
}

export function cloudEnabled() {
  return HAS_FIREBASE
}

function stop(un) {
  try {
    if (typeof un === 'function') un()
  } catch {
    /* already gone */
  }
}

function detachSchool() {
  for (const un of schoolUnsubs) stop(un)
  schoolUnsubs = []
  attachedSchool = undefined
}

function detachAll() {
  for (const un of userUnsubs) stop(un)
  userUnsubs = []
  detachSchool()
}

function clearCloud() {
  cloudProfile = null
  cloudReviews = []
  cloudMine = null
  seenReviews = []
  seenMine = null
  cloudHeld = null
  seenHeld = null
  moderator = false
  queue = []
  cloudPlan = null
}

/** A write the server refused: show what the listeners last saw again. */
function undoOptimistic(err) {
  console.warn('[clearpath] review did not save:', err?.message)
  cloudReviews = seenReviews
  cloudMine = seenMine
  cloudHeld = seenHeld
  emit()
}

/**
 * Listen to the reviews and plan for whichever school is open.
 *
 * Kept separate from the profile listener because the school is often not
 * known yet when someone signs in on a new device: it arrives a moment later
 * inside their profile, and these listeners have to start then, not before.
 */
async function attachSchool(uid) {
  if (attachedSchool === activeSchool) return
  detachSchool()
  attachedSchool = activeSchool
  cloudReviewsReady = false
  const school = activeSchool
  if (!school) {
    cloudReviews = []
    cloudPlan = null
    emit()
    return
  }
  cloudReviews = []
  cloudPlan = null
  const add = (p) =>
    p
      .then((un) => {
        // The school may have changed again while this was loading.
        if (attachedSchool === school) schoolUnsubs.push(un)
        else stop(un)
      })
      .catch(() => {})
  add(
    cloud.watchReviews(school, (list) => {
      if (attachedSchool !== school) return
      cloudReviews = seenReviews = list
      cloudReviewsReady = true
      emit()
    })
  )
  add(
    cloud.watchPlan(uid, school, (grades) => {
      if (attachedSchool !== school) return
      cloudPlan = grades
      emit()
    })
  )
}

async function attach(uid) {
  detachAll()
  const keep = (p) =>
    p
      .then((un) => {
        // Signed out, or someone else signed in, while this was loading.
        if (authUser?.uid === uid) userUnsubs.push(un)
        else stop(un)
      })
      .catch(() => {})
  keep(
    cloud.watchMyReviews(uid, (mine) => {
      if (authUser?.uid !== uid) return
      cloudMine = seenMine = mine
      emit()
    })
  )
  keep(
    cloud.watchMyHeld(uid, (held) => {
      if (authUser?.uid !== uid) return
      cloudHeld = seenHeld = held
      emit()
    })
  )
  cloud
    .isModerator(uid)
    .then((yes) => {
      if (!yes || authUser?.uid !== uid) return
      moderator = true
      emit()
      keep(
        cloud.watchQueue((list) => {
          if (authUser?.uid !== uid) return
          queue = list
          emit()
        })
      )
    })
    .catch(() => {})
  const profileWatch = cloud
    .watchProfile(uid, (data) => {
      cloudProfile = data
      // A fresh device knows nothing until the profile arrives; adopt the
      // school it names and start that school's listeners now.
      if (data?.activeSchool && !activeSchool) {
        activeSchool = data.activeSchool
        write(KEY.active, activeSchool)
      }
      attachSchool(uid)
      emit()
    })
  keep(profileWatch)
  attachSchool(uid)
}

/** Start listening for the signed-in user. Safe to call more than once. */
export function initAuth() {
  if (!HAS_FIREBASE || authStarted) return
  authStarted = true
  const settle = onAuth((user) => {
    authUser = user
    authState = user ? 'signed-in' : 'signed-out'
    if (user) {
      attach(user.uid)
    } else {
      detachAll()
      clearCloud()
    }
    emit()
  })
  // If Firebase never answers, fall back to the signed-out screen rather than
  // leaving someone staring at a spinner.
  Promise.resolve(settle).catch(() => {
    authState = 'signed-out'
    emit()
  })
}

export async function signIn() {
  await signInWithGoogle()
}

export async function signOut() {
  const who = authUser?.uid
  await signOutOfGoogle()
  // A GPA should not be left behind on a shared computer.
  if (who) forgetCollege(who)
  detachAll()
  clearCloud()
  emit()
}

// ---------------------------------- profile ----------------------------------

export function getProfile() {
  return signedIn() ? cloudProfile : profile
}

export function saveProfile(next) {
  if (signedIn()) {
    cloudProfile = { ...(cloudProfile || {}), ...next, createdAt: cloudProfile?.createdAt || Date.now() }
    cloud.saveProfile(authUser.uid, cloudProfile)
    emit()
    return cloudProfile
  }
  profile = { ...(profile || {}), ...next, updatedAt: Date.now() }
  if (!profile.createdAt) profile.createdAt = Date.now()
  write(KEY.profile, profile)
  emit()
  return profile
}

export function resetEverything() {
  profile = null
  mySchools = []
  activeSchool = null
  reviews = []
  compare = []
  samplesOn = false
  plans = {}
  migrationDone = false
  reported = []
  college = {}
  planOpen = null
  for (const k of Object.values(KEY)) {
    try {
      localStorage.removeItem(k)
    } catch {
      /* nothing to do */
    }
  }
  emit()
}

// ---------------------------------- schools ----------------------------------

export function getAllSchools() {
  return SCHOOLS
}

export function getSchool(id) {
  return SCHOOL_MAP[id] || null
}

export function getMySchools() {
  const ids = signedIn() ? cloudProfile?.schools || [] : mySchools
  return ids.map((id) => SCHOOL_MAP[id]).filter(Boolean)
}

export function addSchool(id) {
  if (!SCHOOL_MAP[id]) return
  if (signedIn()) {
    const ids = cloudProfile?.schools || []
    if (!ids.includes(id)) saveProfile({ schools: [...ids, id] })
    if (!activeSchool) setActiveSchool(id)
    else emit()
    return
  }
  if (!mySchools.includes(id)) {
    mySchools = [...mySchools, id]
    write(KEY.schools, mySchools)
  }
  if (!activeSchool) setActiveSchool(id)
  else emit()
}

export function removeSchool(id) {
  if (signedIn()) {
    saveProfile({ schools: (cloudProfile?.schools || []).filter((s) => s !== id) })
  } else {
    mySchools = mySchools.filter((s) => s !== id)
    write(KEY.schools, mySchools)
  }
  if (activeSchool === id) setActiveSchool(getMySchools()[0]?.id || null)
  else emit()
}

export function getActiveSchool() {
  const id = signedIn() ? activeSchool || cloudProfile?.activeSchool : activeSchool
  return id ? SCHOOL_MAP[id] || null : null
}

export function setActiveSchool(id) {
  activeSchool = id
  write(KEY.active, id)
  compare = []
  write(KEY.compare, compare)
  if (signedIn()) {
    cloud.saveProfile(authUser.uid, { activeSchool: id })
    attachSchool(authUser.uid)
  }
  emit()
}

// ---------------------------------- courses ----------------------------------

export function getCourses(schoolId = activeSchool) {
  const school = SCHOOL_MAP[schoolId]
  return school && school.catalog ? COURSES : []
}

export function getCourse(id) {
  return COURSE_MAP[id] || null
}

// ---------------------------------- reviews ----------------------------------

export function samplesEnabled() {
  return samplesOn
}

export function setSamplesEnabled(on) {
  samplesOn = !!on
  write(KEY.samples, samplesOn)
  emit()
}

function allReviews(schoolId = activeSchool) {
  const mine = signedIn() ? cloudReviews : reviews.filter((r) => r.schoolId === schoolId)
  if (!samplesOn) return mine
  return [...buildSampleReviews(schoolId), ...mine]
}

export function getAllReviews(schoolId) {
  return allReviews(schoolId)
}

/**
 * Newest first. Reviews from accounts carry no timestamp on purpose (see
 * cloud.js), so those sort by the school year the class was taken, then by
 * their random id, and come before the timestamped sample and local ones.
 */
function newestFirst(a, b) {
  const ta = a.createdAt ?? Infinity
  const tb = b.createdAt ?? Infinity
  if (ta !== tb) return tb > ta ? 1 : -1
  return (b.year || '').localeCompare(a.year || '') || String(a.id).localeCompare(String(b.id))
}

export function getReviews(courseId, schoolId) {
  return allReviews(schoolId)
    .filter((r) => r.courseId === courseId)
    .sort(newestFirst)
}

/** Your reviews at the open school, joined from your private list. */
function myCloudReviews() {
  const byId = new Map(cloudReviews.map((r) => [r.id, r]))
  return Object.values(cloudMine || {})
    .map((claim) => byId.get(claim.id) && { ...byId.get(claim.id), createdAt: claim.createdAt })
    .filter(Boolean)
}

export function getMyReviews() {
  if (signedIn()) return myCloudReviews().sort(newestFirst)
  return [...reviews].sort(newestFirst)
}

/**
 * Reviews stay locked until you have written one. One that is waiting for a
 * check counts: being held is no reason to shut someone out. While yours are
 * still loading nothing is locked, because there is nothing loaded to hide, and
 * a reviewer should not see a lock flash past on every visit.
 */
export function reviewsLocked() {
  if (signedIn() && (!cloudReviewsReady || cloudMine === null || cloudHeld === null)) return false
  return getMyReviews().length === 0 && !getMyHeld().some((h) => h.status === 'waiting')
}

export function getStats(courseId, schoolId) {
  return summarize(getReviews(courseId, schoolId))
}

export function getStatsByCourse(schoolId = activeSchool) {
  const byCourse = new Map()
  for (const r of allReviews(schoolId)) {
    if (!byCourse.has(r.courseId)) byCourse.set(r.courseId, [])
    byCourse.get(r.courseId).push(r)
  }
  const out = {}
  for (const course of getCourses(schoolId)) {
    out[course.id] = summarize(byCourse.get(course.id) || [])
  }
  return out
}

/** Have you already reviewed this class? One review per class per person. */
export function myReviewFor(courseId) {
  if (signedIn()) return myCloudReviews().find((r) => r.courseId === courseId) || null
  return reviews.find((r) => r.courseId === courseId) || null
}

/**
 * Post a review, or replace yours for that class. In an account it goes through
 * the worker, which may hold it for a person or send it back to be fixed.
 * Comes back as { status: 'posted', count }, { status: 'held' } or
 * { status: 'fix', reasons }, and throws if it could not be sent at all.
 */
export async function addReview(input, { sendAnyway = false } = {}) {
  const schoolId = input.schoolId || activeSchool
  const { courseId } = input
  const base = {
    schoolId,
    courseId,
    scores: { ...input.scores },
    takeAgain: input.takeAgain,
    hours: input.hours ?? null,
    tags: [...(input.tags || [])],
    note: (input.note || '').trim(),
    gradeTaken: input.gradeTaken ?? null,
    year: input.year ?? null,
    anon: input.anon !== false,
  }

  if (signedIn()) {
    const { uid } = authUser
    const answer = await cloud.postReview(base, { sendAnyway })
    // Signed out while it was being checked: it is saved, there is just nobody to show it to.
    if (authUser?.uid !== uid || answer.status === 'fix') return answer
    // Show it now; the listeners say the same thing a moment later.
    if (answer.status === 'posted') {
      const { id, page, createdAt, entry } = answer
      const prev = cloudMine?.[courseId]
      if (activeSchool === schoolId) {
        cloudReviews = [...cloudReviews.filter((r) => r.id !== prev?.id && r.id !== id), { ...entry, id, page, schoolId }]
      }
      cloudMine = { ...(cloudMine || {}), [courseId]: { id, page, createdAt } }
      cloudHeld = (cloudHeld || []).filter((h) => h.courseId !== courseId)
    } else {
      cloudHeld = [...(cloudHeld || []).filter((h) => h.id !== answer.id), { ...answer.held, id: answer.id }]
    }
    emit()
    return { status: answer.status, count: getReviews(courseId, schoolId).length }
  }

  const who = getProfile()
  const review = {
    ...base,
    createdAt: Date.now(),
    id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    author:
      !base.anon && who
        ? { name: who.name, handle: who.handle, color: who.color, classYear: profileClassYear(who), role: who.role ?? null }
        : null,
  }
  reviews = [...reviews.filter((r) => r.courseId !== courseId), review]
  write(KEY.reviews, reviews)
  emit()
  return { status: 'posted', count: getReviews(courseId, schoolId).length }
}

export function deleteReview(id) {
  if (signedIn()) {
    const courseId = Object.keys(cloudMine || {}).find((c) => cloudMine[c].id === id)
    if (!courseId) return
    // An edit of it that is still waiting goes too.
    const heldIds = getMyHeld().filter((h) => h.courseId === courseId).map((h) => h.id)
    cloudReviews = cloudReviews.filter((r) => r.id !== id)
    cloudHeld = getMyHeld().filter((h) => h.courseId !== courseId)
    const { [courseId]: _gone, ...rest } = cloudMine
    cloudMine = rest
    cloud.deleteReview(authUser.uid, courseId, heldIds).catch(undoOptimistic)
    emit()
    return
  }
  reviews = reviews.filter((r) => r.id !== id)
  write(KEY.reviews, reviews)
  emit()
}

// --------------------------------- moderation ---------------------------------

/** Your reviews that are waiting for a person to check them, or were not posted. */
export function getMyHeld() {
  return (signedIn() && cloudHeld) || []
}

/** Take back a review that is waiting, or clear away one that was turned down. */
export function dropHeld(id) {
  const held = getMyHeld().find((h) => h.id === id)
  if (!held) return
  // One that reports took off the page is still your review of that class.
  if (cloudMine?.[held.courseId]?.id === id) {
    deleteReview(id)
    return
  }
  cloudHeld = cloudHeld.filter((h) => h.id !== id)
  cloud.deleteHeld(id).catch(undoOptimistic)
  emit()
}

/** Can this review be reported? Not your own, not an example, and not twice. */
export function canReport(review) {
  return signedIn() && !!review.page && !Object.values(cloudMine || {}).some((c) => c.id === review.id)
}

export function hasReported(id) {
  return reported.includes(id)
}

export async function reportReview(review, reason) {
  await cloud.reportReview(review, reason)
  reported = [...reported, review.id]
  write(KEY.reported, reported)
  emit()
}

export function isModerator() {
  return signedIn() && moderator
}

/** Everything waiting for a moderator, oldest first. */
export function getQueue() {
  return isModerator() ? [...queue].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)) : []
}

export async function moderate(id, action) {
  await cloud.moderateReview(id, action)
  queue = queue.filter((q) => q.id !== id)
  emit()
}

// ---------------------------------- compare ----------------------------------

export const COMPARE_LIMIT = 2

export function getCompare() {
  return compare
}

export function toggleCompare(courseId) {
  if (compare.includes(courseId)) compare = compare.filter((c) => c !== courseId)
  else if (compare.length >= COMPARE_LIMIT) compare = [compare[compare.length - 1], courseId]
  else compare = [...compare, courseId]
  write(KEY.compare, compare)
  emit()
  return compare
}

export function setCompare(next) {
  compare = next.filter(Boolean).slice(0, COMPARE_LIMIT)
  write(KEY.compare, compare)
  emit()
}

// ------------------------------- four year plan -------------------------------

export const PLAN_GRADES = [9, 10, 11, 12]

function emptyPlan() {
  return Object.fromEntries(PLAN_GRADES.map((g) => [g, []]))
}

function normalisePlan(saved) {
  const out = emptyPlan()
  for (const grade of PLAN_GRADES) {
    out[grade] = Array.isArray(saved?.[grade]) ? saved[grade].filter((id) => COURSE_MAP[id]) : []
  }
  return out
}

export function getPlan(schoolId = activeSchool) {
  return normalisePlan(signedIn() ? cloudPlan : plans[schoolId])
}

function savePlanState(schoolId, next) {
  if (signedIn()) {
    cloudPlan = next
    cloud.savePlan(authUser.uid, schoolId, next).catch(() => {})
    emit()
    return
  }
  plans = { ...plans, [schoolId]: next }
  write(KEY.plan, plans)
  emit()
}

export function addToPlan(grade, courseId, schoolId = activeSchool) {
  const plan = getPlan(schoolId)
  for (const g of PLAN_GRADES) plan[g] = plan[g].filter((id) => id !== courseId)
  plan[grade] = [...plan[grade], courseId]
  savePlanState(schoolId, plan)
}

export function removeFromPlan(grade, courseId, schoolId = activeSchool) {
  const plan = getPlan(schoolId)
  plan[grade] = plan[grade].filter((id) => id !== courseId)
  savePlanState(schoolId, plan)
}

export function movePlanCourse(courseId, toGrade, schoolId = activeSchool) {
  addToPlan(toGrade, courseId, schoolId)
}

/** Swap the whole plan in one go, which is how the advisor applies one. */
export function replacePlan(years, schoolId = activeSchool) {
  savePlanState(schoolId, normalisePlan(years))
}

export function clearPlan(schoolId = activeSchool) {
  savePlanState(schoolId, emptyPlan())
}

export function planCourseIds(schoolId = activeSchool) {
  const plan = getPlan(schoolId)
  return PLAN_GRADES.flatMap((g) => plan[g])
}

/** Which dropdown on the Plan tab was left open: 'planner', 'college' or neither. */
export function getPlanOpen() {
  return planOpen
}

export function setPlanOpen(id) {
  planOpen = id
  write(KEY.planOpen, id)
  emit()
}

// ---------------------------------- college ----------------------------------
// A target major, a GPA and test scores. These never go to the cloud, even when
// you are signed in: whoever runs a school's Clearpath can open its database,
// and they may well be a classmate.

const whose = () => (signedIn() ? authUser.uid : 'local')

export function getCollege() {
  return college[whose()] || {}
}

export function saveCollege(patch) {
  college = { ...college, [whose()]: { ...getCollege(), ...patch } }
  write(KEY.college, college)
  emit()
}

function forgetCollege(who) {
  const { [who]: gone, ...rest } = college
  college = rest
  write(KEY.college, college)
}

// --------------------------- moving a browser into an account ---------------------------

/** What is sitting in this browser that an account does not have yet. */
export function localCarryOver() {
  if (!signedIn() || migrationDone) return null
  const localReviews = reviews.length
  const localPlan = Object.values(plans).some((p) =>
    PLAN_GRADES.some((g) => (p?.[g] || []).length)
  )
  if (!profile && !localReviews && !localPlan) return null
  return { profile, reviews: localReviews, plan: localPlan }
}

/** Copy what this browser was holding into the signed-in account. */
export async function importLocalData() {
  if (!signedIn()) return
  const uid = authUser.uid
  const next = {
    ...(profile
      ? {
          name: profile.name,
          handle: profile.handle,
          role: profile.role ?? null,
          grade: profile.grade ?? null,
          color: profile.color,
        }
      : {}),
    schools: [...new Set([...(cloudProfile?.schools || []), ...mySchools])],
  }
  if (Object.keys(next).length) await cloud.saveProfile(uid, next)

  // One at a time: each save reads your list to see whether it replaces one.
  let failed = 0
  for (const r of reviews) {
    // Written before every answer was required, so it cannot be posted as it is.
    if (missingAnswers(r).length) {
      console.warn('[clearpath] an unfinished review stayed in this browser:', r.courseId)
      continue
    }
    await cloud.postReview(r, { sendAnyway: true }).catch((err) => {
      failed += 1
      console.warn('[clearpath] a review from this browser did not move:', err?.message)
    })
  }
  for (const [schoolId, grades] of Object.entries(plans)) {
    if (PLAN_GRADES.some((g) => (grades?.[g] || []).length)) {
      await cloud.savePlan(uid, schoolId, normalisePlan(grades)).catch(() => {
        failed += 1
      })
    }
  }
  // Keep offering until everything has made it, rather than drop what did not.
  if (!failed) dismissCarryOver()
}

export function dismissCarryOver() {
  migrationDone = true
  write(KEY.migrated, true)
  emit()
}
