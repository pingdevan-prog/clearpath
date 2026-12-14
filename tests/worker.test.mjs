// Posting, reporting and moderating, through the worker's own code, against
// the Firestore emulator.
//
// Run with the emulator up:  FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm test

import { after, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore'
import { emulator, newId } from './emulator.mjs'
import { reviewWorker, token } from './worker.mjs'
import { nameFits } from '../worker/src/check.ts'
import { verifyIdToken } from '../worker/src/auth.ts'
import { accessToken } from '../worker/src/firestore.ts'

const PROJECT = 'demo-worker'
const PAGE = 'westlake__0'
const emu = emulator(PROJECT)
const owner = emu.admin()
const worker = reviewWorker(PROJECT)

const review = (over = {}) => ({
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

const post = (uid, over, name) => worker.call('/review', token(uid, name), review(over))
const read = async (path) => (await getDoc(doc(owner, path))).data()
const page = async (n = PAGE) => (await read(`reviewPages/${n}`))?.reviews || {}
const list = async (name) => (await getDocs(collection(owner, name))).docs.map((d) => ({ id: d.id, ...d.data() }))

/** Post a review that goes straight up, and return its id. */
async function up(uid, over) {
  const { body } = await post(uid, over)
  assert.equal(body.status, 'posted', JSON.stringify(body))
  return body.id
}

const report = (uid, id, reason = 'fake') => worker.call('/report', token(uid), { id, page: PAGE, reason })
const moderate = (id, action, uid = 'mod') => worker.call('/moderate', token(uid), { id, action })

beforeEach(async () => {
  worker.reset()
  await emu.clear()
  await setDoc(doc(owner, 'admins', 'mod'), { added: true })
})
after(() => emu.close())

describe('posting', () => {
  test('a fair review goes straight up, with nothing that says who wrote it', async () => {
    const { status, body } = await post('alice')
    assert.equal(status, 200)
    assert.equal(body.status, 'posted')
    const { schoolId, ...entry } = review()
    assert.deepEqual(await page(), { [body.id]: { ...entry, author: null } })
    assert.deepEqual(Object.keys(await read(`reviewPages/${PAGE}`)).sort(), ['reviews', 'schoolId'])
    assert.ok(!JSON.stringify(await read(`reviewPages/${PAGE}`)).includes('alice'))
    const mine = await read('myReviews/alice')
    assert.deepEqual(mine.reviews['ap-biology'], { id: body.id, page: PAGE, createdAt: body.createdAt })
    assert.match(body.id, /^[a-z2-7]{20}$/)
  })

  test('needs a real sign in', async () => {
    assert.equal((await worker.call('/review', null, review())).status, 401)
    assert.equal((await worker.call('/review', 'forged', review())).status, 401)
    assert.deepEqual(await page(), {})
  })

  test('every slider, the yes or no and the hours are required here too', async () => {
    for (const over of [
      { takeAgain: null },
      { hours: null },
      { hours: '100' },
      { scores: { difficulty: 7, workload: 6, fun: 8 } },
      { scores: { difficulty: 7, workload: 6, fun: 8, value: 11 } },
      { scores: { difficulty: 7, workload: 6, fun: 8, value: 5.5 } },
      { scores: null },
      { courseId: 'not-a-class' },
      { courseId: 'constructor' },
      { schoolId: 'nowhere' },
      { note: 'x'.repeat(401) },
    ]) {
      assert.equal((await post('alice', over)).status, 400, JSON.stringify(over))
    }
    assert.deepEqual(await page(), {})
  })

  test('anything extra in the request is left out', async () => {
    const id = await up('alice', { uid: 'alice', tags: ['Hands-on labs', 'made up'], year: 'x', gradeTaken: 13, author: { name: 'Bob' } })
    const entry = (await page())[id]
    assert.equal(entry.uid, undefined)
    assert.deepEqual([entry.tags, entry.year, entry.gradeTaken, entry.author], [['Hands-on labs'], null, null, null])
  })

  test('a signed review uses the saved profile, whatever the request says', async () => {
    await setDoc(doc(owner, 'users', 'alice'), { name: 'Alice Ng', color: '#2F7BEA', handle: 'a' })
    const { body } = await post('alice', { anon: false, author: { name: 'Bob' } }, 'Alice Ng')
    assert.deepEqual((await page())[body.id].author, { name: 'Alice Ng', color: '#2F7BEA' })
  })

  test('reviewing the same class again replaces the first one', async () => {
    const first = await up('alice', { note: 'first' })
    const second = await up('alice', { note: 'second' })
    assert.notEqual(first, second)
    assert.deepEqual(Object.keys(await page()), [second])
  })

  test('two posts for one class at the same moment leave one review', async () => {
    const done = await Promise.all([post('alice', { note: 'a' }), post('alice', { note: 'b' }), post('alice', { note: 'c' })])
    assert.deepEqual(done.map((d) => d.body.status), ['posted', 'posted', 'posted'])
    const ids = Object.keys(await page())
    assert.equal(ids.length, 1)
    assert.equal((await read('myReviews/alice')).reviews['ap-biology'].id, ids[0])
  })

  test('a full page opens the next one, and an edit stays where it was', async () => {
    const id = await up('alice')
    assert.deepEqual(await read('pageFill/westlake'), { page: 0, n: 1 })
    await setDoc(doc(owner, 'pageFill', 'westlake'), { page: 0, n: 499 })
    const last = await up('bob')
    assert.ok((await page())[last])
    const next = await up('carol')
    assert.deepEqual(Object.keys(await page('westlake__1')), [next])
    assert.deepEqual(await read('pageFill/westlake'), { page: 1, n: 1 })
    const edit = await up('alice', { note: 'edited' })
    assert.ok((await page())[edit])
  })

  test('one account can only post so many times a day', async () => {
    await setDoc(doc(owner, 'limits', 'alice'), { day: new Date().toISOString().slice(0, 10), n: 40 })
    assert.equal((await post('alice')).status, 429)
    await setDoc(doc(owner, 'limits', 'alice'), { day: '2020-01-01', n: 40 })
    assert.equal((await post('alice')).status, 200)
  })
})

describe('the check', () => {
  test('the model sees the review, and not who wrote it', async () => {
    await setDoc(doc(owner, 'users', 'uid-of-alice'), { name: 'Alice Ng', color: null })
    await post('uid-of-alice', { anon: false }, 'Alice Ng')
    assert.equal(worker.asked.length, 1)
    assert.match(worker.asked[0], /AP Biology/)
    assert.match(worker.asked[0], /The labs are the best part/)
    assert.doesNotMatch(worker.asked[0], /Alice|uid-of/)
  })

  test('a review with nothing written does not use the model', async () => {
    await up('alice', { note: '   ' })
    assert.equal(worker.asked.length, 0)
  })

  test('something the author can fix comes back to them, and nothing is saved', async () => {
    worker.answer = () => ({ problems: ['teacher'], why: 'Names a teacher.' })
    const { body } = await post('alice')
    assert.deepEqual(body, { status: 'fix', reasons: ['teacher'] })
    assert.deepEqual(await page(), {})
    assert.deepEqual(await list('heldReviews'), [])
  })

  test('sending it anyway puts it in the queue', async () => {
    worker.answer = () => ({ problems: ['teacher'], why: 'Names a teacher.' })
    const { body } = await post('alice', { sendAnyway: true })
    assert.equal(body.status, 'held')
    assert.equal(body.held.uid, undefined)
    const [held] = await list('heldReviews')
    assert.equal(held.id, body.id)
    assert.deepEqual([held.uid, held.status, held.reasons, held.why], ['alice', 'waiting', ['teacher'], 'Names a teacher.'])
    assert.deepEqual(await page(), {})
  })

  test('trolling and insults are held without being told how to get through', async () => {
    for (const problem of ['mean', 'joke', 'spam', 'other']) {
      worker.answer = () => ({ problems: [problem], why: 'x' })
      assert.equal((await post('alice')).body.status, 'held', problem)
    }
    // One waiting review per class, however many times they try.
    assert.equal((await list('heldReviews')).length, 1)
    assert.deepEqual(await page(), {})
  })

  test('answers that contradict each other are questioned without the model', async () => {
    const note = ''
    for (const over of [
      { scores: { difficulty: 5, workload: 1, fun: 5, value: 5 }, hours: '5+' },
      { scores: { difficulty: 5, workload: 10, fun: 5, value: 5 }, hours: '<1' },
      { scores: { difficulty: 5, workload: 5, fun: 1, value: 1 }, takeAgain: true },
      { scores: { difficulty: 5, workload: 5, fun: 10, value: 10 }, takeAgain: false },
    ]) {
      assert.deepEqual((await post('alice', { ...over, note })).body, { status: 'fix', reasons: ['mismatch'] }, JSON.stringify(over))
    }
    // Strong but consistent opinions are nobody's business.
    await up('alice', { note, scores: { difficulty: 10, workload: 8, fun: 2, value: 1 }, takeAgain: false, hours: '5+' })
    await up('alice', { note, scores: { difficulty: 1, workload: 3, fun: 10, value: 10 }, takeAgain: true, hours: '<1' })
  })

  const hated = { scores: { difficulty: 10, workload: 9, fun: 1, value: 1 }, takeAgain: false, hours: '5+' }
  const loved = { scores: { difficulty: 1, workload: 1, fun: 10, value: 10 }, takeAgain: true, hours: '<1' }
  const opinionOnly = () => ({ problems: [], gives_reason: false, why: '' })

  test('every score at the extreme needs a reason', async () => {
    // The first troll review on the live site, word for word.
    worker.answer = opinionOnly
    const troll = { ...hated, note: 'boring never take it worst class ever' }
    assert.deepEqual((await post('alice', troll)).body, { status: 'fix', reasons: ['vague'] })
    // Gushing is treated the same as trashing.
    assert.deepEqual((await post('alice', { ...loved, note: 'best class ever!!!' })).body, { status: 'fix', reasons: ['vague'] })
    assert.deepEqual(await page(), {})

    // Nothing written at all gives no reason either, and the model is not needed to see that.
    worker.asked = []
    for (const over of [hated, loved]) {
      assert.deepEqual((await post('alice', { ...over, note: '' })).body, { status: 'fix', reasons: ['vague'] })
    }
    assert.equal(worker.asked.length, 0)

    // Sent as it is, a person decides.
    assert.equal((await post('alice', { ...troll, sendAnyway: true })).body.status, 'held')
    assert.deepEqual((await list('heldReviews')).map((h) => h.reasons), [['vague']])
    assert.deepEqual(await page(), {})
  })

  test('the same scores with a reason go straight up', async () => {
    worker.answer = () => ({ problems: [], gives_reason: true, why: '' })
    await up('alice', { ...hated, note: 'Three hours of homework a night and the tests cover things we never went over.' })
    await up('bob', { ...loved, note: 'You build a robot all year and there are no tests.' })
  })

  test('a short opinion is enough when the scores are not all extreme', async () => {
    worker.answer = opinionOnly
    await up('alice', { scores: { difficulty: 8, workload: 7, fun: 3, value: 4 }, takeAgain: false, note: 'boring' })
    // Very hard, a lot of work, not fun and still worth it is a real opinion.
    await up('bob', { scores: { difficulty: 10, workload: 10, fun: 2, value: 10 }, hours: '5+', note: 'so worth it' })
  })

  test('a late check asks for a reason too, of a person', async () => {
    worker.answer = () => { throw new Error('quota') }
    assert.equal((await post('alice', { ...hated, note: 'worst class ever' })).body.status, 'held')
    worker.answer = opinionOnly
    await worker.recheck()
    const [held] = await list('heldReviews')
    assert.deepEqual([held.reasons, held.needsCheck, held.status], [['vague'], false, 'waiting'])
  })

  test("signing with someone else's name is questioned", async () => {
    await setDoc(doc(owner, 'users', 'eve'), { name: 'Alice Ng', color: null })
    assert.deepEqual((await post('eve', { anon: false }, 'Eve Stone')).body, { status: 'fix', reasons: ['name'] })
    assert.ok(nameFits('Alex', 'Alexander Chen'))
    assert.ok(nameFits('alexander c', 'Alex Chen'))
    assert.ok(nameFits('José', 'Jose Ruiz'))
    assert.ok(nameFits('李明', 'Li Ming'))
    assert.ok(!nameFits('Mr Smith', 'Eve Stone'))
  })

  test('when the model is down or talks nonsense the review waits, and is read later', async () => {
    for (const broken of [() => { throw new Error('quota') }, () => ({ nope: 1 }), () => 'hello']) {
      worker.answer = broken
      assert.equal((await post('alice')).body.status, 'held')
    }
    assert.deepEqual((await list('heldReviews')).map((h) => [h.reasons, h.needsCheck]), [[['unchecked'], true]])

    await worker.recheck()
    assert.equal((await list('heldReviews')).length, 1, 'still down, so still waiting')

    worker.reset()
    await worker.recheck()
    assert.equal((await list('heldReviews')).length, 0)
    assert.equal(Object.keys(await page()).length, 1)
  })

  test('a late check can still find something', async () => {
    worker.answer = () => { throw new Error('quota') }
    await post('alice')
    worker.answer = () => ({ problems: ['joke'], why: 'A story about a dragon.' })
    await worker.recheck()
    const [held] = await list('heldReviews')
    assert.deepEqual([held.reasons, held.why, held.needsCheck, held.status], [['joke'], 'A story about a dragon.', false, 'waiting'])
    worker.asked = []
    await worker.recheck()
    assert.equal(worker.asked.length, 0, 'and it is not read again')
  })

  test('made up problems from the model are ignored', async () => {
    worker.answer = () => ({ problems: ['vibes', 'constructor'], why: 'x' })
    assert.equal((await post('alice')).body.status, 'posted')
  })
})

describe('reports', () => {
  test('three people hide a review, two do not, and one person counts once', async () => {
    const id = await up('alice')
    for (let i = 0; i < 4; i++) await report('bob', id)
    await report('carol', id, 'mean')
    assert.ok((await page())[id], 'two reporters')
    assert.equal((await read(`reports/${id}`)).open, true)

    assert.deepEqual((await report('dan', id)).body, { status: 'thanks' })
    assert.deepEqual(await page(), {})
    const [held] = await list('heldReviews')
    assert.deepEqual([held.id, held.uid, held.source, held.status], [id, 'alice', 'reports', 'waiting'])
    assert.deepEqual(held.reportedAs.sort(), ['fake', 'mean'])
    assert.equal((await read(`reports/${id}`)).open, false)
  })

  test('cannot be about your own review, one that is gone, or nothing', async () => {
    const id = await up('alice')
    assert.equal((await report('alice', id)).status, 400)
    assert.equal((await report('bob', newId())).status, 200)
    assert.equal((await report('bob', 'x')).status, 400)
    assert.equal((await report('bob', id, 'boring')).status, 400)
    assert.equal((await worker.call('/report', null, { id, page: PAGE, reason: 'fake' })).status, 401)
    assert.deepEqual(await list('reports'), [])
  })

  test('a hidden review that is put back stays up, however many report it again', async () => {
    const id = await up('alice')
    for (const uid of ['bob', 'carol', 'dan']) await report(uid, id)
    assert.equal((await moderate(id, 'keep')).status, 200)
    assert.ok((await page())[id])
    assert.deepEqual(await list('heldReviews'), [])
    for (const uid of ['eve', 'finn', 'gus', 'hal']) await report(uid, id)
    assert.ok((await page())[id])
    assert.equal((await read(`reports/${id}`)).open, false)
  })

  test('posting again does not clear a review that reports hid', async () => {
    const id = await up('alice')
    for (const uid of ['bob', 'carol', 'dan']) await report(uid, id)
    worker.answer = () => ({ problems: ['joke'], why: 'x' })
    await post('alice')
    assert.deepEqual((await list('heldReviews')).map((h) => h.source).sort(), ['check', 'reports'])
    // A fair one does replace it, and it counts as the review for that class.
    worker.reset()
    const next = await up('alice')
    assert.deepEqual(await list('heldReviews'), [])
    assert.deepEqual(Object.keys(await page()), [next])
    await moderate(id, 'keep')
    assert.deepEqual(Object.keys(await page()), [next])
  })
})

describe('moderating', () => {
  const hold = async (uid, over) => {
    worker.answer = () => ({ problems: ['joke'], why: 'x' })
    const { body } = await post(uid, over)
    worker.reset()
    assert.equal(body.status, 'held')
    return body.id
  }

  test('only a moderator can, even for their own review', async () => {
    const id = await hold('alice')
    assert.equal((await moderate(id, 'keep', 'alice')).status, 403)
    assert.equal((await moderate(id, 'keep', 'bob')).status, 403)
    assert.deepEqual(await page(), {})
  })

  test('keep puts a held review up, in place of the old one', async () => {
    const old = await up('alice', { note: 'old' })
    const id = await hold('alice', { note: 'new' })
    assert.deepEqual(Object.keys(await page()), [old], 'the old one stays up meanwhile')
    await moderate(id, 'keep')
    assert.deepEqual(Object.keys(await page()), [id])
    assert.equal((await read('myReviews/alice')).reviews['ap-biology'].id, id)
    assert.deepEqual(await list('heldReviews'), [])
  })

  test('remove turns a held review down, and the author is told', async () => {
    const id = await hold('alice')
    await moderate(id, 'remove')
    assert.deepEqual(await page(), {})
    assert.deepEqual((await list('heldReviews')).map((h) => [h.id, h.status]), [[id, 'declined']])
    // It cannot be brought back, and writing a better one clears it away.
    await moderate(id, 'keep')
    assert.deepEqual(await page(), {})
    await up('alice')
    assert.deepEqual(await list('heldReviews'), [])
  })

  test('a review its author deleted while it waited does not come back', async () => {
    const id = await hold('alice')
    const real = worker.deps.db.get.bind(worker.deps.db)
    // The author deletes it after the moderator's page has loaded it.
    worker.deps.db.get = async (path, tx) => {
      const found = await real(path, tx)
      if (path === `heldReviews/${id}` && !tx) await worker.deps.db.commit([worker.deps.db.del(path)])
      return found
    }
    try {
      await moderate(id, 'keep')
    } finally {
      delete worker.deps.db.get
    }
    assert.deepEqual(await page(), {})
  })

  test('a reported review that is still up can be kept or removed', async () => {
    const a = await up('alice')
    const b = await up('bob')
    await report('carol', a)
    await report('carol', b)
    await moderate(a, 'keep')
    await moderate(b, 'remove')
    assert.deepEqual(Object.keys(await page()), [a])
    assert.deepEqual((await list('reports')).map((r) => [r.id, r.open, r.cleared]), [[a, false, true]])
    assert.deepEqual((await read('myReviews/bob')).reviews, {})
    assert.deepEqual((await list('heldReviews')).map((h) => [h.uid, h.status]), [['bob', 'declined']])
    assert.ok((await read('myReviews/alice')).reviews['ap-biology'])
  })

  test('removing one that reports hid frees the class for a new review', async () => {
    const id = await up('alice')
    for (const uid of ['bob', 'carol', 'dan']) await report(uid, id)
    await moderate(id, 'remove')
    assert.deepEqual((await read('myReviews/alice')).reviews, {})
    await up('alice')
    assert.equal(Object.keys(await page()).length, 1)
  })
})

describe('sign-in tokens', async () => {
  const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  )
  const jwk = await crypto.subtle.exportKey('jwk', publicKey)
  const findKey = async (kid) => (kid === 'k1' ? jwk : undefined)
  const now = Math.floor(Date.now() / 1000)
  const good = { iss: 'https://securetoken.google.com/p', aud: 'p', sub: 'alice', name: 'Alice Ng', iat: now - 5, exp: now + 600 }
  const make = async (claims, header = { alg: 'RS256', kid: 'k1' }) => {
    const body = `${b64(header)}.${b64(claims)}`
    return `${body}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, Buffer.from(body))).toString('base64url')}`
  }
  const check = (t) => verifyIdToken(t, 'p', findKey)

  test('a genuine one gives the account', async () => {
    assert.deepEqual(await check(await make(good)), { uid: 'alice', name: 'Alice Ng' })
  })

  test('forged, stale and foreign ones do not', async () => {
    assert.equal(await check(''), null)
    assert.equal(await check('a.b.c'), null)
    assert.equal(await check(await make({ ...good, exp: now - 1 })), null)
    assert.equal(await check(await make({ ...good, aud: 'other' })), null)
    assert.equal(await check(await make({ ...good, iss: 'https://securetoken.google.com/other' })), null)
    assert.equal(await check(await make({ ...good, sub: '' })), null)
    assert.equal(await check(await make(good, { alg: 'RS256', kid: 'k2' })), null)
    assert.equal(await check(await make(good, { alg: 'none', kid: 'k1' })), null)
    const [h, , s] = (await make(good)).split('.')
    assert.equal(await check(`${h}.${b64({ ...good, sub: 'bob' })}.${s}`), null)
  })
})

test('the service account signs for a token Google would accept, and reuses it', async () => {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  )
  const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64')
  const sa = {
    client_email: 'worker@p.iam.gserviceaccount.com',
    project_id: 'p',
    private_key: `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`,
  }
  const real = globalThis.fetch
  const sent = []
  globalThis.fetch = async (url, init) => {
    sent.push([url, init])
    return Response.json({ access_token: 'abc', expires_in: 3600 })
  }
  try {
    assert.equal(await accessToken(sa), 'abc')
    assert.equal(await accessToken(sa), 'abc')
  } finally {
    globalThis.fetch = real
  }
  assert.equal(sent.length, 1)
  assert.equal(sent[0][0], 'https://oauth2.googleapis.com/token')
  const [h, c, s] = sent[0][1].body.get('assertion').split('.')
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, Buffer.from(s, 'base64url'), Buffer.from(`${h}.${c}`))
  assert.ok(ok)
  const claims = JSON.parse(Buffer.from(c, 'base64url'))
  assert.equal(claims.iss, sa.client_email)
  assert.equal(claims.aud, 'https://oauth2.googleapis.com/token')
  assert.match(claims.scope, /datastore/)
})
