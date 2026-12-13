import test from 'node:test'
import assert from 'node:assert/strict'
import { PointerTracker } from 'palka/input'

const point = (pointerId, screenX = 0, screenY = 0) => ({ pointerId, screenX, screenY })

test('only the first pointer owns the press, moves and release', () => {
  const pointer = new PointerTracker()
  const first = point(0)
  const next = point(0, 1)
  assert.equal(pointer.move(first), 'ignored')
  assert.equal(pointer.down(first), true)
  assert.equal(pointer.down(point(0, 10)), false)
  assert.equal(pointer.down(point(2)), false)
  assert.equal(pointer.move(point(2, 1)), 'ignored')
  assert.equal(pointer.current, first)
  assert.equal(pointer.move(next), 'start')
  assert.equal(pointer.cancel(2), false)
  assert.equal(pointer.up(2), false)
  assert.equal(pointer.start, first)
  assert.equal(pointer.current, next)
  assert.equal(pointer.move(first), 'drag')
  assert.equal(pointer.up(0), true)
  assert.equal(pointer.up(0), false)
  assert.equal(pointer.pointerId, null)
  assert.equal(pointer.start, null)
  assert.equal(pointer.current, null)
  assert.equal(pointer.dragging, false)
})

test('screen threshold is crossed once, and resets after cancellation', () => {
  const pointer = new PointerTracker({ dragThreshold: 5 })
  pointer.down(point(1, 10, 10))
  assert.equal(pointer.move(point(1, 13, 14)), 'pending')
  assert.equal(pointer.move(point(1, 14, 14)), 'start')
  assert.equal(pointer.move(point(1, 10, 10)), 'drag')
  assert.equal(pointer.cancel(1), true)
  assert.equal(pointer.down(point(2)), true)
  assert.equal(pointer.move(point(2, 1)), 'pending')
  assert.equal(pointer.up(1), false)
  assert.equal(pointer.cancel(), true)
  assert.equal(pointer.cancel(), false)
})

test('single-device adapters may omit the ID and a stationary press remains a click', () => {
  const pointer = new PointerTracker()
  const sample = { screenX: 4, screenY: 7 }
  pointer.down(sample)
  assert.equal(pointer.pointerId, 0)
  assert.equal(pointer.move(sample), 'pending')
  assert.equal(pointer.up(0), true)
  assert.equal(pointer.active, false)
})

test('separate trackers accept simultaneous independent gestures', () => {
  const a = new PointerTracker()
  const b = new PointerTracker()
  a.down(point(1))
  b.down(point(2))
  a.cancel()
  assert.equal(b.move(point(2, 50)), 'start')
  assert.equal(b.up(2), true)
})
