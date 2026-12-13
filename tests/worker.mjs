// The worker's own review code (worker/src/reviews.ts) against the Firestore
// emulator. Two things are swapped: an ID token is just "test:<uid>:<name>", and
// the model is whatever the test says it answers.

import { handleReviews, recheck } from '../worker/src/reviews.ts'
import { Firestore } from '../worker/src/firestore.ts'

const HOST = `http://${process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'}`

export const WORKER_URL = 'https://clearpath-advisor.clearpathschool.workers.dev'

export function token(uid, name = uid) {
  return `test:${uid}:${name}`
}

export function reviewWorker(project) {
  const worker = {
    /** What the model was sent, newest last. */
    asked: [],
    /** Return the model's answer, or throw as it would when the quota is gone. */
    answer: () => ({ problems: [], why: '' }),
    deps: {
      db: new Firestore({ project, host: HOST, token: async () => 'owner' }),
      verify: async (t) => {
        const [kind, uid, name] = t.split(':')
        return kind === 'test' ? { uid, name } : null
      },
      ask: async ({ text }) => {
        worker.asked.push(text)
        return JSON.stringify(worker.answer(JSON.parse(text)))
      },
    },
    async call(path, auth, body) {
      const request = new Request(WORKER_URL + path, {
        method: 'POST',
        headers: auth ? { Authorization: `Bearer ${auth}` } : {},
        body: JSON.stringify(body),
      })
      return handleReviews(path, request, worker.deps)
    },
    recheck: () => recheck(worker.deps),
    reset() {
      worker.asked = []
      worker.answer = () => ({ problems: [], why: '' })
    },
    /** Answer the app's own fetches to the worker's address from here. */
    intercept() {
      const real = globalThis.fetch
      globalThis.fetch = async (url, init) => {
        if (!String(url).startsWith(WORKER_URL)) return real(url, init)
        const { status, body } = await handleReviews(new URL(url).pathname, new Request(url, init), worker.deps)
        return Response.json(body, { status })
      }
    },
  }
  return worker
}
