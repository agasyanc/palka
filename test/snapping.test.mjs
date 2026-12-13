import test from 'node:test'
import assert from 'node:assert/strict'
import { snapValue, snapAngle } from 'palka/snapping'
import { Point, Rectangle, scaleFromDrag } from 'palka/geometry'

test('nearest stop wins in overlapping zones, ties preserve caller order', () => {
  const stops = Object.freeze([1, 0, -1])
  assert.equal(snapValue(-0.9, stops, 3), -1)
  assert.equal(snapValue(0.5, stops), 1)
  assert.equal(snapValue(2, [], 5), 2)
  assert.equal(snapValue(2, stops, 1), 2)
  assert.equal(snapValue(2, stops, 0), 2)
})

test('angle steps accept degrees and radians without wrapping or converting units', () => {
  assert.equal(snapAngle(383, 15), 390)
  assert.equal(snapAngle(-23, 15), -30)
  assert.equal(snapAngle(-7.5, 5), -5)
  assert.equal(snapAngle(Math.PI / 3, Math.PI / 4), Math.PI / 4)
  for (const step of [0, -1, NaN, Infinity]) assert.equal(snapAngle(13, step), 13)
})

test('a centered drag halves the lever arm and uniform scaling preserves reflections', () => {
  const options = {
    bounds: Object.freeze(new Rectangle(10, 20, 100, 50)),
    pivot: Object.freeze(new Point(-1, -1)),
    delta: Object.freeze(new Point(-75, 25))
  }
  assert.deepEqual(scaleFromDrag(options), { factor: new Point(0.25, 1.5), origin: new Point(10, 20) })
  assert.deepEqual(scaleFromDrag({ ...options, centered: true, uniform: true }),
    { factor: new Point(-2, 2), origin: new Point(60, 45) })
})

test('scale stops use distance in drawing units and can be replaced or disabled', () => {
  const scale = (dx, overrides = {}) => scaleFromDrag({
    bounds: new Rectangle(0, 0, 30, 20), pivot: new Point(-1, 0),
    delta: new Point(dx, 100), tolerance: 6, ...overrides
  }).factor
  assert.deepEqual(scale(6), new Point(1.2, 1))
  assert.deepEqual(scale(5), new Point(1, 1))
  assert.deepEqual(scale(28, { stops: [2] }), new Point(2, 1))
  assert.deepEqual(scale(-61), new Point(-1, 1))
  assert.deepEqual(scale(-31), new Point(0, 1))
  assert.equal(scale(-31, { stops: [] }).x, -1 / 30)
  assert.equal(scale(-31, { tolerance: 0 }).x, -1 / 30)
})

test('zero span and tiny boxes keep stable axes even when snap zones overlap', () => {
  const drag = dx => scaleFromDrag({ bounds: new Rectangle(0, 0, 2, 0),
    pivot: new Point(1, 1), delta: new Point(dx, 50), tolerance: 6 }).factor
  assert.deepEqual(drag(0.1), new Point(1, 1))
  assert.deepEqual(drag(1), new Point(0, 1))
  assert.deepEqual(drag(3.9), new Point(-1, 1))
})
