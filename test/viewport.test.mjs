import test from 'node:test'
import assert from 'node:assert/strict'
import { Viewport } from 'palka/viewport'
import { Camera, clipMatrix } from 'palka/camera'
import { Point, Rectangle } from 'palka/geometry'

test('two views can frame the same bounds independently without a surface', () => {
  const main = new Viewport({ width: 800, height: 600 })
  const mini = new Viewport({ width: 200, height: 120 })
  const bounds = new Rectangle(10, 20, 100, 100)
  assert.ok(main.camera instanceof Camera)
  main.fit(bounds)
  mini.fit(bounds, { padding: 10 })
  assert.equal(main.zoom, 6)
  assert.equal(mini.zoom, 1)
  main.center(new Point(20, 30), 2)
  assert.deepEqual(main.rect, new Rectangle(-180, -120, 400, 300))
  assert.deepEqual(main.toScreen(20, 30), new Point(400, 300))
  assert.deepEqual(main.toWorld(400, 300), new Point(20, 30))
  assert.deepEqual(mini.toScreen(60, 70), new Point(100, 60))
})

test('resize publishes the new logical size once and rejects invalid sizes atomically', () => {
  const view = new Viewport()
  const log = []
  view.watch('resize', v => log.push([v.width, v.height]))
  view.watch('change', (v, reason) => log.push(reason))
  view.fit(new Rectangle(0, 0, 10, 10))
  view.resize(90.5, 120)
  view.resize(90.5, 120)
  assert.throws(() => view.resize(40, NaN), RangeError)
  assert.throws(() => new Viewport({ width: -1 }), RangeError)
  assert.deepEqual([view.width, view.height], [90.5, 120])
  view.camera.panBy(new Point(1, 0))
  assert.deepEqual(log, [[90.5, 120], 'resize', 'camera'])
})

test('disposing one view releases only its own camera subscription', () => {
  const camera = new Camera()
  const a = new Viewport({ camera })
  const b = new Viewport({ camera })
  const log = []
  a.watch('change', () => log.push('a'))
  b.watch('change', () => log.push('b'))
  camera.set(2)
  a.destroy()
  a.destroy()
  a.resize(800, 600)
  camera.set(3)
  assert.deepEqual(log, ['a', 'b', 'b'])
  assert.equal(b.zoom, 3)
})

test('fit handles a point, a line and a subarea with a zoom ceiling', () => {
  const view = new Viewport({ width: 400, height: 200 })
  const point = new Rectangle(10, 20, 0, 0)
  view.fit(point)
  assert.equal(view.zoom, 1)
  view.fit(point, { emptyExtent: 100 })
  assert.equal(view.zoom, 2)
  view.fit(new Rectangle(10, 0, 0, 40), { area: new Rectangle(20, 30, 200, 200), maxZoom: 4 })
  assert.equal(view.zoom, 4)
  assert.deepEqual(view.toScreen(10, 20), new Point(120, 130))
})

test('one frozen view aligns Canvas and clip space across camera changes and resizes', () => {
  const viewport = new Viewport({ width: 400, height: 200 })
  viewport.camera.set(2, new Point(20, 40))
  const view = viewport.renderView()
  viewport.camera.set(3, Point.zero())
  viewport.resize(800, 600)
  assert.deepEqual(view.rect, new Rectangle(-10, -20, 200, 100))
  assert.equal(view.zoom, 2)
  assert.deepEqual([view.width, view.height], [400, 200])
  const m = view.matrix
  const projection = clipMatrix(m, view.width, view.height)
  const x = 40, y = 55
  assert.equal(m.a * x + m.tx, 100)
  assert.equal(m.d * y + m.ty, 150)
  assert.ok(Math.abs(projection[0] * x + projection[6] + 0.5) < 1e-6)
  assert.ok(Math.abs(projection[4] * y + projection[7] + 0.5) < 1e-6)
  assert.throws(() => { view.zoom = 4 }, TypeError)
  assert.throws(() => { view.matrix.tx = 0 }, TypeError)
  assert.throws(() => { view.rect.width = 0 }, TypeError)
  const next = viewport.renderView()
  assert.equal(next.zoom, 3)
  assert.equal(next.width, 800)
  assert.equal(next.matrix.tx, 0)
})
