import test from 'node:test'
import assert from 'node:assert/strict'
import { Cursor, CursorTheme } from 'palka/input'

test('overrides keep the latest base and only publish visible changes', () => {
  const cursor = new Cursor('text')
  const seen = []
  cursor.watch('change', name => seen.push(name))
  cursor.set('text')
  const drag = cursor.temporary('grabbing', { priority: 2 })
  const hover = cursor.temporary('grab')
  cursor.set('copy')
  hover()
  hover()
  drag()
  assert.deepEqual(seen, ['grabbing', 'copy'])
  assert.equal(cursor.current, 'copy')
})

test('latest equal priority wins, stale releases cannot remove a new override', () => {
  const cursor = new Cursor()
  const a = cursor.temporary('grab')
  const b = cursor.temporary('wait')
  a()
  assert.equal(cursor.current, 'wait')
  cursor.clear()
  assert.equal(cursor.current, 'default')
  cursor.temporary('grab')
  b()
  assert.equal(cursor.current, 'grab')
  assert.throws(() => cursor.temporary('wait', { priority: NaN }), RangeError)
})

test('theme supports lazy images, invalidation, native aliases and replacement', () => {
  const theme = new CursorTheme()
  let calls = 0
  const stop = theme.register('rotate', () => ({ url: String(++calls) }))
  assert.equal(calls, 0)
  assert.equal(theme.resolve('rotate'), theme.resolve('rotate'))
  theme.invalidate()
  assert.equal(theme.resolve('rotate').url, '2')
  const off = theme.register('rotate', 'grab')
  stop()
  assert.equal(theme.resolve('rotate'), 'grab')
  off()
  assert.equal(theme.resolve('rotate'), 'rotate')
})
