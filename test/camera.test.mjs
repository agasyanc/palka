import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera, clipMatrix } from 'palka/camera'
import { Point, Rectangle } from 'palka/geometry'

test('coordinates round trip and visible bounds stay in world units', () => {
  const view = new Camera({ zoom: 2, pan: new Point(-10, 20) })
  assert.deepEqual(view.toScreen(-3, 5), new Point(-16, 30))
  assert.deepEqual(view.toWorld(-16, 30), new Point(-3, 5))
  assert.deepEqual(view.visibleRect(400, 200), new Rectangle(5, -10, 200, 100))
})

test('clamped zoom preserves the world point under the pointer', () => {
  const view = new Camera({ minZoom: 0.5, maxZoom: 4, pan: new Point(3, -5) })
  const anchor = new Point(100, 50)
  for (const [factor, zoom] of [[2, 2], [10, 4], [0.01, 0.5]]) {
    view.zoomAt(anchor, factor)
    assert.equal(view.zoom, zoom)
    assert.deepEqual(view.toWorld(100, 50), new Point(97, 55))
  }
})

test('atomic changes report previous values once and isolate mutable input', () => {
  const view = new Camera()
  const changes = []
  view.watch('change', (camera, zoom, pan) => changes.push([camera.zoom, camera.pan.x, zoom, pan.x]))
  const point = new Point(10, 20)
  view.set(2, point)
  view.set(2, point)
  point.x = 7
  assert.ok(Object.isFrozen(view.pan))
  view.panBy(new Point(5, 0))
  assert.deepEqual(changes, [[2, 10, 1, 0], [2, 15, 2, 10]])
})

test('fit respects the local area, padding and a per-call zoom ceiling', () => {
  const view = new Camera()
  const area = new Rectangle(20, 40, 220, 120)
  const bounds = new Rectangle(-10, -5, 20, 10)
  view.fit(bounds, area, { padding: 10 })
  assert.equal(view.zoom, 10)
  assert.deepEqual(view.pan, area.center)
  view.fit(bounds, area, { maxZoom: 2 })
  assert.equal(view.zoom, 2)
  view.fit(bounds, Rectangle.ZERO)
  assert.equal(view.zoom, 2)
})

test('lines fit on one axis and points center at the clamped zoom', () => {
  const view = new Camera({ maxZoom: 20 })
  const area = new Rectangle(0, 0, 100, 100)
  view.fit(new Rectangle(5, 0, 0, 20), area)
  assert.equal(view.zoom, 5)
  view.fit(new Rectangle(5, 10, 0, 0), area)
  assert.equal(view.zoom, 20)
  assert.deepEqual(view.toScreen(5, 10), area.center)
})

test('invalid inputs never leave partial state', () => {
  assert.throws(() => new Camera({ minZoom: 0 }), RangeError)
  assert.throws(() => new Camera({ minZoom: 2, maxZoom: 1 }), RangeError)
  const view = new Camera()
  assert.throws(() => view.set(NaN), RangeError)
  assert.throws(() => view.set(2, new Point(Infinity, 1)), RangeError)
  assert.equal(view.zoom, 1)
  assert.deepEqual(view.pan, Point.zero())
})

test('Canvas and shader transforms agree at both corners and the center', () => {
  const view = new Camera({ zoom: 2, pan: new Point(32, -16) })
  const matrix = view.matrix
  const output = new Float32Array(9)
  const m = clipMatrix(matrix, 512, 256, output)
  assert.equal(m, output)
  for (const [x, y, u, v] of [[0, 0, -1, 1], [256, 128, 0, 0], [512, 256, 1, -1]]) {
    const p = view.toWorld(x, y)
    assert.deepEqual(matrix.transformPoint(p), new Point(x, y))
    assert.deepEqual([m[0]*p.x + m[3]*p.y + m[6], m[1]*p.x + m[4]*p.y + m[7]], [u, v])
  }
  assert.throws(() => clipMatrix(matrix, 0, 256), RangeError)
  assert.throws(() => clipMatrix(matrix, 512, 256, new Float32Array(8)), RangeError)
})

test('reveal uses screen padding and follows oversized bounds without oscillation', () => {
  const view = new Camera({zoom: 2})
  const area = new Rectangle(20, 10, 100, 80)
  const box = new Rectangle(70, 0, 5, 120)
  view.reveal(box, area, {padding: 10})
  assert.deepEqual(view.pan, new Point(-40, -40))
  const pan = view.pan
  view.reveal(box, area)
  assert.equal(view.pan, pan)
  assert.equal(view.zoom, 2)
})
