// Lets Node load the app's own src/lib/store.js and src/lib/cloud.js as Vite
// would: extensionless imports resolve to .js, image imports become empty
// strings, and src/lib/firebase.js is swapped for firebase-shim.mjs, which
// talks to the emulator and lets a test choose who is signed in.

import { registerHooks } from 'node:module'

const SHIM = new URL('./firebase-shim.mjs', import.meta.url).href
const SRC = new URL('../src/', import.meta.url).href

registerHooks({
  resolve(specifier, context, next) {
    const fromSrc = context.parentURL?.startsWith(SRC)
    if (fromSrc && specifier === './firebase') return { url: SHIM, shortCircuit: true }
    if (fromSrc && /\.(webp|svg|png|jpe?g)$/.test(specifier)) {
      return { url: 'data:text/javascript,export default ""', shortCircuit: true }
    }
    if (fromSrc && specifier.startsWith('.') && !/\.[cm]?js$/.test(specifier)) {
      return next(`${specifier}.js`, context)
    }
    return next(specifier, context)
  },
})
