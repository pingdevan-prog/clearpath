// Talks to a running Firestore emulator. Uses the app's own `firebase` package,
// so the tests need nothing installed beyond what the app already has.
//
// FIRESTORE_EMULATOR_HOST picks the emulator (default 127.0.0.1:8080). Each
// test file uses its own demo project id, because the emulator keeps rules and
// data per project and `node --test` runs files in parallel.

import { readFileSync } from 'node:fs'
import { deleteApp, initializeApp } from 'firebase/app'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'

const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':')
const BASE = `http://${HOST}:${PORT}`

export function emulator(project) {
  const apps = []
  let n = 0

  /** A Firestore client signed in as `uid`, or signed out when uid is null. */
  function dbAs(uid) {
    const app = initializeApp({ projectId: project, apiKey: 'emulator' }, `${project}-${n++}`)
    const db = getFirestore(app)
    connectFirestoreEmulator(db, HOST, Number(PORT), uid ? { mockUserToken: { sub: uid, user_id: uid } } : undefined)
    apps.push(app)
    return db
  }

  return {
    dbAs,
    /** Bypasses the rules, for seeding data the way the Firebase console would. */
    admin: () => {
      const app = initializeApp({ projectId: project, apiKey: 'emulator' }, `${project}-${n++}`)
      const db = getFirestore(app)
      connectFirestoreEmulator(db, HOST, Number(PORT), { mockUserToken: 'owner' })
      apps.push(app)
      return db
    },
    async loadRules(path) {
      const content = readFileSync(path, 'utf8')
      const res = await fetch(`${BASE}/emulator/v1/projects/${project}:securityRules`, {
        method: 'PUT',
        body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } }),
      })
      if (!res.ok) throw new Error(`Rules did not load:\n${await res.text()}`)
    },
    async clear() {
      const res = await fetch(`${BASE}/emulator/v1/projects/${project}/databases/(default)/documents`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new Error(`Could not clear the emulator: ${res.status}`)
    },
    async close() {
      await Promise.all(apps.map((a) => deleteApp(a).catch(() => {})))
    },
  }
}

/** Resolves if Firestore refused the request for permissions, throws otherwise. */
export async function denied(promise) {
  try {
    await promise
  } catch (err) {
    if (err?.code === 'permission-denied') return
    throw err
  }
  throw new Error('Expected the rules to refuse this, but it was allowed')
}

/** A review id shaped like the ones the app makes. */
export function newId() {
  const abc = 'abcdefghijklmnopqrstuvwxyz234567'
  let out = ''
  for (let i = 0; i < 20; i++) out += abc[Math.floor(Math.random() * 32)]
  return out
}
