import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Shortcuts } from 'palka/shortcuts'
import { DomKeyboard, keyboardFocus } from 'palka/dom'

test('physical keys, explicit characters, exact modifiers and scope precedence', () => {
  const keys = new Shortcuts('meta')
  const log = []
  const scopes = ['tool','canvas']
  const press = props => keys.keydown({ code: 'KeyV', key: 'м', ...props }, scopes)
  const stop = keys.bind('canvas', { V: () => log.push('move'), 'Mod+V': () => log.push('paste') })
  keys.register('key:м', { scope: 'tool', run: () => { log.push('letter'); return false } })
  assert.equal(press(), true)
  assert.equal(press({ metaKey: true }), true)
  assert.equal(press({ ctrlKey: true }), false)
  assert.equal(press({ metaKey: true, shiftKey: true }), false)
  assert.equal(press({ isComposing: true }), false)
  assert.equal(press({ defaultPrevented: true }), false)
  assert.equal(press({ getModifierState: k => k === 'AltGraph' }), false)
  assert.deepEqual(log, ['letter','move','paste'])
  stop()
  assert.equal(press(), false)
})

test('registration is atomic, a stale disposer cannot remove replacements', () => {
  const keys = new Shortcuts()
  const run = () => {}
  const stop = keys.register('Mod+A', { scope: 'canvas', run })
  assert.throws(() => keys.bind('canvas', { C: run, 'Ctrl+KeyA': run }), /Duplicate/)
  assert.equal(keys.keydown({ code: 'KeyC' }, ['canvas']), false)
  assert.throws(() => keys.bind('canvas', { 'Shft+A': run }), /modifier/)
  stop()
  keys.bind('canvas', { 'Ctrl+A': run })
  stop()
  assert.equal(keys.keydown({ code: 'KeyA', ctrlKey: true }, ['canvas']), true)
})

test('held keys release once on up, unregister, cancel or destroy', () => {
  const keys = new Shortcuts()
  let starts = 0, releases = 0
  const bind = () => keys.hold('Space', { scope: 'canvas', start() { starts++; return () => releases++ } })
  const press = () => keys.keydown({ code: 'Space' }, ['canvas'])
  const stop = bind()
  press(); press()
  keys.keyup({ code: 'Space' }); keys.keyup({ code: 'Space' })
  press(); stop()
  bind(); press(); keys.cancel()
  press(); keys.destroy()
  assert.equal(press(), false)
  assert.equal(starts, 4)
  assert.equal(releases, 4)
})

test('repeat and guards are per binding', () => {
  const keys = new Shortcuts()
  let count = 0
  keys.register('ArrowUp', { scope: 'tool', when: () => false, run: () => assert.fail() })
  keys.register('ArrowUp', { scope: 'canvas', repeat: true, run: () => count++ })
  keys.register('A', { scope: 'canvas', run: () => assert.fail() })
  for (const code of ['ArrowUp','KeyA']) assert.ok(keys.keydown({ code, repeat: true }, ['tool','canvas']))
  assert.equal(count, 1)
})

test('DOM routing isolates composition, honors shadow fields and releases listeners', () => {
  const root = new EventTarget()
  const textInput = new EventTarget()
  const field = { matches: () => true }
  assert.equal(keyboardFocus({ composedPath: () => [field] }), 'field')
  const calls = []
  const keyboard = new DomKeyboard(root, { textInput, keydown: (_, focus) => calls.push(focus), cancel: () => calls.push('cancel') })
  const controller = new AbortController()
  keyboard.attach(controller.signal)
  keyboard.attach()
  const key = () => textInput.dispatchEvent(new Event('keydown'))
  textInput.dispatchEvent(new Event('compositionstart'))
  key()
  textInput.dispatchEvent(new Event('compositionend'))
  key()
  root.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Dead' }))
  root.dispatchEvent(new Event('keydown'))
  root.dispatchEvent(new Event('blur'))
  controller.abort()
  key()
  assert.deepEqual(calls, ['text','surface','cancel','cancel'])
})
