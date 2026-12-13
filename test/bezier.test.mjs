import test from 'node:test'
import assert from 'node:assert/strict'
import { Point } from 'palka/geometry'
import {
  arcSegments, cubicArcLength, cubicCurvature, cubicDerivative, cubicExtrema,
  cubicPoint, cubicSecondDerivative, distanceToCubic, fitCurveSegmentAdaptively, splitCubic
} from 'palka/bezier'

const curve = { p0: new Point(), p1: new Point(0, 4), p2: new Point(4, 4), p3: new Point(4, 0) }

test('a cubic uses the shared Point constructor and has a stationary y at its apex', () => {
  assert.deepEqual(cubicPoint(curve, 0.5), new Point(2, 3))
  assert.deepEqual(cubicExtrema(curve), [0.5])
  assert.deepEqual(cubicDerivative(curve, 0.5), new Point(6, 0))
  assert.deepEqual(cubicSecondDerivative(curve, 0.5), new Point(0, -24))
  assert.equal(cubicCurvature(curve, 0.5), -2 / 3)
  assert.equal(distanceToCubic(curve, new Point(2, 4)), 1)
})

test('split preserves positions and length, including reversed intervals', () => {
  const [a, b] = splitCubic(curve, 0.25)
  assert.deepEqual(a.p3, b.p0)
  assert.deepEqual(cubicPoint(b, 0.5), cubicPoint(curve, 0.625))
  assert.equal(cubicArcLength(a) + cubicArcLength(b), 8)
  assert.equal(cubicArcLength(curve, 1, 0, 15), 8)
  assert.throws(() => cubicArcLength(curve, 0, 1, 0), RangeError)
})

test('degenerate cubics have zero length and curvature', () => {
  const p = new Point(1, 2)
  const flat = { p0: p, p1: p, p2: p, p3: p }
  assert.equal(cubicArcLength(flat), 0)
  assert.equal(cubicCurvature(flat, 0), 0)
})

test('adaptive fitting follows sampled circular arcs', () => {
  const [arc] = arcSegments(new Point(), 50, 0, Math.PI / 2)
  const points = Array.from({ length: 31 }, (_, i) => cubicPoint(arc, i / 30))
  const fits = fitCurveSegmentAdaptively(points, null, null, 1, 2, 4)
  assert.deepEqual(fits[0].bezier.p0, points[0])
  assert.deepEqual(fits.at(-1).bezier.p3, points.at(-1))
  assert.ok(fits.every(fit => fit.error.maxDistance <= 1))
})
