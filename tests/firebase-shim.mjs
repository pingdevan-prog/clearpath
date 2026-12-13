// Stands in for src/lib/firebase.js in tests: same exports, but connected to
// the Firestore emulator, with setUser() in place of a Google sign-in popup.

import { deleteApp, initializeApp } from 'firebase/app'
import * as firestore from 'firebase/firestore'

const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':')

export const HAS_FIREBASE = true

let project = 'demo-store'
let current = null
let authCallback = null
let n = 0

export function useProject(id) {
  project = id
}

/** Sign in as `uid`, or sign out with null, and tell the store. */
export async function setUser(uid) {
  if (current) {
    const old = current
    current = null
    await deleteApp(old.app).catch(() => {})
  }
  if (uid) {
    const app = initializeApp({ projectId: project, apiKey: 'emulator' }, `shim-${n++}`)
    const db = firestore.getFirestore(app)
    firestore.connectFirestoreEmulator(db, HOST, Number(PORT), { mockUserToken: { sub: uid, user_id: uid } })
    const authInstance = { currentUser: { getIdToken: async () => `test:${uid}:${uid}` } }
    current = { uid, app, fb: { app, firestore, db, authInstance } }
  }
  authCallback?.(uid ? { uid, email: `${uid}@example.com`, displayName: uid, photoURL: null } : null)
}

export async function loadFirebase() {
  return current?.fb ?? null
}

export async function onAuth(fn) {
  authCallback = fn
  fn(current ? { uid: current.uid } : null)
  return () => {}
}

export async function signInWithGoogle() {}

export async function signOutOfGoogle() {
  await setUser(null)
}
