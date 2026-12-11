// ---------------------------------------------------------------------------
// Firebase project config.
//
// Paste the config object from the Firebase console here:
//   console.firebase.google.com -> your project -> Project settings ->
//   "Your apps" -> the web app -> "SDK setup and configuration" -> Config
//
// These values are NOT secrets. Every Firebase web app ships them in its
// JavaScript — they identify the project, they do not grant access to it.
// What keeps the data safe is firestore.rules, not hiding this file.
//
// While this is left blank, Clearpath runs exactly as it did before accounts:
// everything stays in this browser, with no sign-in. Fill it in and the app
// switches to Google sign-in and synced accounts on the next build.
// ---------------------------------------------------------------------------

// On clearpathclasses.com, sign-in runs through that same domain, so Google's
// account picker names Clearpath's own address instead of the Firebase
// project. It needs the helper pages in docs/__/auth (`npm run auth-helper`).
// Everywhere else, the dev server and the old github.io address, keeps
// Firebase's default helper.
const OWN_DOMAIN = 'clearpathclasses.com'
const onOwnDomain = typeof window !== 'undefined' && window.location.hostname === OWN_DOMAIN

export const firebaseConfig = {
  apiKey: 'AIzaSyAio0qtNGuDF-cNbirl-BfCSxiQIqsipmU',
  authDomain: onOwnDomain ? OWN_DOMAIN : 'clearpath-96f1c.firebaseapp.com',
  projectId: 'clearpath-96f1c',
  storageBucket: 'clearpath-96f1c.firebasestorage.app',
  messagingSenderId: '372672134877',
  appId: '1:372672134877:web:c4ec11f9fdbe11900de534',
}

// On the dev server only, `?local` in the address runs the app without sign-in,
// so screens can be checked without a Google account. Builds ignore it.
const LOCAL_PREVIEW = import.meta.env.DEV && new URLSearchParams(window.location.search).has('local')

/** True once the config above is filled in. */
export const HAS_FIREBASE = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId) && !LOCAL_PREVIEW
