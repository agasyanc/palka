import test from 'node:test'
import assert from 'node:assert/strict'
import { AutoPan, AutoPanController, Camera } from 'palka/camera'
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

function loop(options = {}) {
  let time = 0, id = 0
  const queue = new Map(), moves = []
  const controller = new AutoPanController({
    bounds: () => area,
    pan: delta => moves.push(delta),
    now: () => time,
    frames: {
      requestAnimationFrame(fn) { queue.set(id, fn); return id++ },
      cancelAnimationFrame(key) { queue.delete(key) }
    },
    ...options
  })
  return {
    controller, moves, queue,
    tick(ms = 20) {
      time += ms
      for (const [key, fn] of [...queue]) {
        if (queue.delete(key)) fn()
      }
    }
  }
}

test('updates coalesce and a stationary pointer keeps moving with a capped frame interval', () => {
  const { controller, queue, moves, tick } = loop({ maxSpeed: 500 })
  controller.update({ x: 20, y: 80 })
  tick(0)
  const pointer = { x: 420, y: 80 }
  controller.update(pointer)
  pointer.x = 100
  assert.equal(queue.size, 1)
  tick()
  tick(2000)
  assert.deepEqual(moves.map(p => p.x), [-10, -25])
  controller.update(pointer)
  tick()
  assert.equal(queue.size, 0)
  tick(5000)
  controller.update({ x: 20, y: 80 })
  tick()
  assert.equal(moves[2].x, 10)
})

test('current bounds, stop and destruction prevent stale frames', () => {
  let width = 400
  const { controller, queue, moves, tick } = loop({ bounds: () => ({ width, height: 200 }) })
  const edge = { x: 400, y: 100 }
  controller.update(edge)
  controller.stop()
  assert.equal(queue.size, 0)
  controller.update(edge)
  tick()
  width = 600
  tick()
  assert.equal(queue.size, 0)
  width = 400
  controller.update(edge)
  controller.destroy()
  controller.update(edge)
  tick()
  assert.equal(queue.size, 0)
  assert.equal(moves.length, 1)
})

test('a pan callback can end the gesture or fail without leaving a frame behind', () => {
  let calls = 0
  const { controller, queue, tick } = loop({ pan(delta, position) {
    assert.deepEqual(position, pointer)
    assert.equal(delta.x, 18)
    if (++calls === 1) controller.stop()
    else throw Error('preview failed')
  } })
  const pointer = { x: 20, y: 100 }
  controller.update(pointer)
  tick()
  assert.equal(queue.size, 0)
  controller.update(pointer)
  assert.throws(() => tick(), /preview failed/)
  assert.equal(queue.size, 0)
  controller.update(pointer)
  assert.equal(queue.size, 1)
  controller.stop()
})
