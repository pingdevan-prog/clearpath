// Copies Firebase's sign-in helper pages into docs/__/auth, so that signing in
// on clearpathclasses.com runs through that domain and Google's account picker
// says "to continue to clearpathclasses.com" instead of naming the Firebase
// project. This is Option 4 in
// https://firebase.google.com/docs/auth/web/redirect-best-practices
//
// Run `npm run auth-helper` again if Google sign-in ever breaks on the live
// site: Firebase updates these files now and then, and stale copies can stop
// working. Then publish docs/ as usual.
//
// The HTML pages are saved with .html on the end because GitHub Pages serves a
// file with no extension as a download, and it answers /__/auth/handler with
// handler.html. Firebase's /__/firebase/init.json is not copied: the project
// does not use Firebase Hosting, so that file does not exist there either.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'docs', '__', 'auth')
// Read rather than imported: firebaseConfig.js uses Vite-only values.
const config = readFileSync(join(root, 'src', 'lib', 'firebaseConfig.js'), 'utf8')
const projectId = config.match(/projectId:\s*'([^']+)'/)?.[1]
if (!projectId) {
  console.error('No projectId found in src/lib/firebaseConfig.js')
  process.exit(1)
}
const source = `https://${projectId}.firebaseapp.com/__/auth`

const FILES = [
  ['handler', 'handler.html'],
  ['handler.js', 'handler.js'],
  ['experiments.js', 'experiments.js'],
  ['iframe', 'iframe.html'],
  ['iframe.js', 'iframe.js'],
  ['links', 'links.html'],
  ['links.js', 'links.js'],
]

mkdirSync(out, { recursive: true })
for (const [from, to] of FILES) {
  const res = await fetch(`${source}/${from}`)
  if (!res.ok) {
    console.error(`${from}: ${res.status}. Nothing after this was copied.`)
    process.exit(1)
  }
  const body = Buffer.from(await res.arrayBuffer())
  writeFileSync(join(out, to), body)
  console.log(`${to.padEnd(16)} ${body.length} bytes`)
}
// Without this, GitHub Pages runs the folder through Jekyll, which skips
// anything whose name starts with an underscore, __ included.
writeFileSync(join(root, 'docs', '.nojekyll'), '')
console.log('docs/.nojekyll')
