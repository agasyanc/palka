import test from 'node:test'
import assert from 'node:assert/strict'
import { AutoPan, Camera } from 'palka/camera'
import { Point, Rectangle } from 'palka/geometry'

const area = new Rectangle(20, 10, 400, 200)
const pan = new AutoPan()

test('edge depth is quadratic and the camera moves opposite to the drag', () => {
  assert.deepEqual(pan.step(new Point(60, 50), area, 1), Point.zero())
  assert.deepEqual(pan.step(new Point(40, 100), area, 1), new Point(225, 0))
  assert.deepEqual(pan.step(new Point(420, 100), area, 1 / 60), new Point(-15, 0))
  assert.deepEqual(pan.step(new Point(80, 10), area, 1), new Point(0, 900))
  assert.deepEqual(pan.step(new Point(80, 300), area, 1), new Point(0, -900))
  const corner = pan.step(new Point(-30, 250), area, 1)
  assert.ok(corner.x > 0 && corner.y === -corner.x)
  assert.ok(Math.abs(corner.length() - 900) < 1e-9)
})

test('camera displacement depends on elapsed time and logical size, independent of zoom', () => {
  const edge = new AutoPan({ margin: 20, maxSpeed: 480 })
  for (const fps of [30, 60, 120]) {
    const camera = new Camera({ zoom: 2 })
    for (let i = 0; i < fps; i++) camera.panBy(edge.step({ x: 90, y: 50 }, { width: 100, height: 100 }, 1 / fps))
    assert.equal(camera.pan.x, -120)
    assert.equal(camera.toWorld(90, 50).x, 105)
  }
})

test('tiny views keep a neutral center and empty views or paused clocks do not move', () => {
  const small = { width: 20, height: 30 }
  assert.ok(pan.step(new Point(10, 15), small, 1).is_zero)
  assert.equal(pan.step(new Point(15, 15), small, 1).x, -225)
  assert.ok(pan.step(Point.zero(), { ...small, height: 0 }, 1).is_zero)
  assert.ok(pan.step(Point.zero(), small, -1).is_zero)
  assert.throws(() => new AutoPan({ margin: 0 }), RangeError)
  assert.throws(() => new AutoPan({ maxSpeed: Infinity }), RangeError)
})
