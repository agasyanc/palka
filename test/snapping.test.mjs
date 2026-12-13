import test from 'node:test'
import assert from 'node:assert/strict'
import { snapValue, snapAngle } from 'palka/snapping'
import { Point, Rectangle, scaleFromDrag, snapDirection, SnapResolver } from 'palka/geometry'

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

test('direction snaps in radians, preserving length and the input vector', () => {
  const input = Object.freeze(new Point(3, -4))
  const snapped = snapDirection(input, Math.PI / 4)
  assert.ok(Math.abs(snapped.angle() + Math.PI / 4) < 1e-12)
  assert.equal(snapped.length(), 5)
  assert.deepEqual(snapDirection(input, 0), input)
  assert.deepEqual(snapDirection(Point.zero(), Math.PI), Point.zero())
})

test('one translation can align different sources on each axis', () => {
  const snap = new SnapResolver()
  const a = new Point(5, 15), b = new Point(100, 100)
  snap.addPoint(new Point(12, 300), 'corner')
  snap.addY(110, 'baseline')
  const result = snap.snapDelta([a, b], Object.freeze(new Point(6, 8)), 3)
  assert.deepEqual(result.delta, new Point(7, 10))
  assert.equal(result.x.source, a)
  assert.equal(result.x.data, 'corner')
  assert.equal(result.y.source, b)
  assert.equal(result.y.data, 'baseline')
  assert.deepEqual(result.y.target, new Point(106, 110))
})

test('ties use perpendicular distance then insertion order, with a strict tolerance', () => {
  const snap = new SnapResolver()
  const p = new Point(4, 8)
  assert.deepEqual(snap.snapPoint(p, 10).point, p)
  snap.addX(new Point(3, 100))
  snap.addX(new Point(5, 10), 'near')
  snap.addX(new Point(3, 6), 'later')
  assert.equal(snap.snapPoint(p, 2).x.data, 'near')
  assert.deepEqual(snap.snapPoint(p, 1).point, p)
  assert.deepEqual(snap.snapDelta([], p, 2).delta, p)
})

test('lines project beyond the given vector and can belong to a single source', () => {
  const snap = new SnapResolver()
  const p = new Point(130, 128)
  snap.addLine(p, Point.zero())
  snap.addLine(Point.zero(), new Point(2, 2), 'edge', p)
  assert.deepEqual(snap.snapPoint(p.copy(), 6).point, p)
  const { point, line } = snap.snapPoint(p, 6)
  assert.equal(line.data, 'edge')
  assert.ok(point.distance(new Point(129, 129)) < 1e-10)
  assert.deepEqual(snap.snapPoint(p, 1).point, p)
})

test('a later axis match cannot retain half a line projection', () => {
  const snap = new SnapResolver()
  const a = new Point(10, 12), b = new Point(100, 200)
  snap.addLine(Point.zero(), new Point(1, 1))
  assert.ok(snap.snapPoint(a, 6).line)
  snap.addX(101)
  for (const sources of [[a, b], [b, a]]) {
    const result = snap.snapDelta(sources, Point.zero(), 6)
    assert.deepEqual(result.delta, new Point(1, 0))
    assert.equal(result.line, undefined)
    assert.equal(result.y, undefined)
  }
})

test('prepared searches agree with linear searches on unsorted, repeated and near-tied coordinates', () => {
  const sources = [new Point(-1, 0), new Point(2, 1)]
  const snap = new SnapResolver()
  // Keep the set below the automatic indexing threshold for the reference run.
  for (let i = 0; i < 96; i++) {
    snap.addPoint(new Point((37 * i) % 29, (19 * i) % 11), i)
  }
  snap.addX(4 + 0.9e-9)
  snap.addX(4 + 1.8e-9)
  snap.addLine(Point.zero(), new Point(2, 1))
  const run = () => Array.from({ length: 240 }, (_, i) =>
    snap.snapDelta(sources, new Point(i / 5 - 8, i % 17 - 2), i % 3 + 0.5))
  const expected = run()
  snap.prepare()
  snap.prepare()
  assert.deepEqual(run(), expected)
})

test('indexes preserve tie order, strict boundaries, independent additions and temporary axes', () => {
  const snap = new SnapResolver()
  const origin = Point.zero()
  snap.prepare()
  snap.addX(2, 'first')
  snap.addX(-2, 'second')
  snap.addY(-4, 'old')
  snap.prepare()
  assert.equal(snap.snapPoint(origin, 2).x, undefined)
  assert.equal(snap.snapPoint(origin, 5).x.data, 'first')
  const result = snap.snapDelta([origin], origin, 5, { x: new Point(1, 80), y: new Point(10, -1) })
  assert.deepEqual(result.delta, new Point(1, -1))
  assert.deepEqual(snap.snapPoint(origin, 5).point, new Point(2, -4))
  snap.addY(3, 'new')
  assert.deepEqual(snap.snapPoint(origin, 5).point, new Point(2, 3))
  snap.addPoint(new Point(1, 1))
  snap.prepare()
  assert.deepEqual(snap.snapPoint(origin, 5).point, new Point(1, 1))
})

test('repeated single queries and large groups see the same targets after lazy indexing', () => {
  const snap = new SnapResolver()
  for (let i = 0; i < 500; i++) snap.addPoint(new Point(2 * i, 500 - i), i)
  const p = new Point(19, 490)
  const before = snap.snapPoint(p, 3)
  for (let i = 0; i < 64; i++) assert.deepEqual(snap.snapPoint(p, 3), before)
  snap.addX(19, 'later')
  assert.equal(snap.snapDelta([p, new Point(20, 490)], Point.zero(), 3).x.data, 10)
  const group = Array.from({ length: 100 }, (_, i) => new Point(19 + 2 * i, 490))
  const result = snap.snapDelta(group, Point.zero(), 3)
  assert.equal(result.x.data, 'later')
  assert.equal(result.y.data, 10)
})
