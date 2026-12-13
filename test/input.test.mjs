import test from 'node:test'
import assert from 'node:assert/strict'
import { getModifiers } from 'palka/input'

test('plain input snapshots retain independent flags with a configurable primary key', () => {
  const keys = Object.freeze({ shiftKey: true, ctrlKey: true })
  assert.deepEqual(getModifiers(keys), { primary: true, shift: true, ctrl: true, meta: false, alt: false })
  assert.equal(getModifiers(keys, 'meta').primary, false)
  assert.equal(getModifiers({ metaKey: true }, 'either').primary, true)
  assert.equal(getModifiers({ metaKey: true }, 'ctrl').primary, false)
  assert.equal(getModifiers({}, 'either').primary, false)
})

test('key transitions override stale flags while preserving the other keys', () => {
  for (const [key, flag] of [['Control', 'ctrl'], ['Meta', 'meta'], ['Shift', 'shift'], ['Alt', 'alt']]) {
    const held = getModifiers({ type: 'keydown', key, shiftKey: true }, 'either')
    assert.equal(held[flag], true)
    assert.equal(held.shift, true)
    assert.equal(held.primary, flag === 'ctrl' || flag === 'meta')
    const released = getModifiers({ type: 'keyup', key, [flag + 'Key']: true }, 'either')
    assert.equal(released[flag], false)
    assert.equal(released.primary, false)
  }
})
