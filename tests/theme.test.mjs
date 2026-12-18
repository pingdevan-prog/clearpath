// Light, dark or auto. Needs no emulator.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { THEME_KEY, THEMES, resolveTheme } from '../src/lib/theme.js'

test('auto follows the device, and a choice beats it', () => {
  assert.deepEqual(THEMES, ['light', 'dark', 'auto'])
  assert.equal(resolveTheme('auto', true), 'dark')
  assert.equal(resolveTheme('auto', false), 'light')
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
  // Anything unknown, such as an old or edited saved value, counts as auto.
  assert.equal(resolveTheme('sepia', true), 'dark')
  assert.equal(resolveTheme(null, false), 'light')
})

test('the page sets the saved choice before it draws, from the same key', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const head = html.slice(0, html.indexOf('</head>'))
  assert.ok(head.includes(`'${THEME_KEY}'`), 'index.html reads the theme key in <head>')
  assert.ok(head.includes('dataset.theme'), 'and sets it on the page')
  assert.ok(head.indexOf(THEME_KEY) < head.indexOf('stylesheet'), 'before the fonts and styles load')
})

test('the dark colours hang on the choice, not straight on the device setting', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.doesNotMatch(css, /prefers-color-scheme/)
  assert.match(css, /:root\[data-theme='dark'\]/)
})
