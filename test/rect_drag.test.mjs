import test from 'node:test'
import assert from 'node:assert/strict'
import { Rectangle, moveRect, resizeRect } from 'palka/geometry'

const rect = Object.freeze(new Rectangle(100, 100, 400, 200))
const bounds = Object.freeze(new Rectangle(10, 20, 800, 600))
const resize = (x, y, options = {}) => resizeRect({ rect, handle: 'bottom-right', delta: { x, y }, ...options }).to_xywh

test('move from the original rectangle, clamping each axis independently', () => {
  const delta = { x: 900, y: -300 }
  assert.deepEqual(moveRect({ rect, delta }).to_xywh, [1000, -200, 400, 200])
  assert.deepEqual(moveRect({ rect, delta, bounds }).to_xywh, [410, 20, 400, 200])
  assert.deepEqual(moveRect({ rect, delta, bounds: new Rectangle(5, 6, 90, 60) }).to_xywh, [5, 6, 400, 200])
})

test('all eight handles keep the opposite side or corner fixed', () => {
  for (const [handle, expected] of Object.entries({
    'top-left': [140, 120, 360, 180], top: [100, 120, 400, 180], 'top-right': [100, 120, 440, 180],
    left: [140, 100, 360, 200], right: [100, 100, 440, 200],
    'bottom-left': [140, 100, 360, 220], bottom: [100, 100, 400, 220], 'bottom-right': [100, 100, 440, 220]
  })) assert.deepEqual(resize(40, 20, { handle }), expected, handle)
})

test('proportional drag uses either axis for enlargement and reduction', () => {
  assert.deepEqual(resize(-80, 0, { uniform:true }), [100, 100, 320, 160])
  assert.deepEqual(resize(0, 60, { uniform:true }), [100, 100, 520, 260])
  assert.deepEqual(resize(90, -50, { handle:'top', uniform:true }), [50, 50, 500, 250])
})

test('centered drag follows the pointer until the nearest edge limits both sides', () => {
  assert.deepEqual(resize(40, 0, { centered:true }), [60, 100, 480, 200])
  assert.deepEqual(resize(200, 0, { centered:true, uniform:true, bounds }), [10, 55, 580, 290])
  assert.deepEqual(resize(-500, 60, { handle:'top-left', centered:true, bounds }), [10, 160, 580, 80])
})

test('bound sizes jointly and prevent flips, including impossible minimums', () => {
  assert.deepEqual(resize(-900, -400), [100, 100, 0, 0])
  assert.deepEqual(resize(-900, -400, { uniform:true, minWidth:260, minHeight:80 }), [100, 100, 260, 130])
  assert.deepEqual(resize(800, 500, { maxWidth:600, maxHeight:240, uniform:true }), [100, 100, 480, 240])
  assert.deepEqual(resize(100, 100, { bounds, minWidth:900, minHeight:600 }), [100, 100, 710, 520])
  assert.deepEqual(resize(300, 500, { bounds, rect:new Rectangle(100,390,400,200), uniform:true }).map(Math.round), [100,390,460,230])
  assert.deepEqual(resize(80, 60, { uniform:true, rect: Rectangle.ZERO }), [0, 0, 80, 60])
})
