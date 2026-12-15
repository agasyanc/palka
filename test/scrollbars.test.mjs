import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Camera, Scrollbars, scrollbarGeometry } from 'palka/camera'
import { Point, Rectangle } from 'palka/geometry'

function setup(options = {}) {
  const camera = new Camera()
  const bars = new Scrollbars({
    camera, bounds: () => new Rectangle(0, 0, 4000, 3000), padding: 500, ...options
  })
  bars.resize(800, 600)
  return { bars, camera }
}

test('one axis works in a timeline without a camera, clamps offsets and respects short tracks', () => {
  const axis = { track: 200, view: 10, extent: 40, offset: 15 }
  assert.deepEqual(scrollbarGeometry(axis), { start: 75, length: 50, travel: 150, range: 30 })
  assert.equal(scrollbarGeometry({ ...axis, offset: -2 }).start, 0)
  assert.equal(scrollbarGeometry({ ...axis, offset: 80 }).start, 150)
  assert.equal(scrollbarGeometry({ ...axis, extent: 10000 }).length, 30)
  assert.deepEqual(scrollbarGeometry({ ...axis, track: 12 }), { start: 0, length: 12, travel: 0, range: 30 })
  assert.deepEqual(scrollbarGeometry({ ...axis, extent: 0 }), { start: 0, length: 200, travel: 0, range: 0 })
  assert.throws(() => scrollbarGeometry({ ...axis, view: NaN }), RangeError)
  assert.throws(() => scrollbarGeometry({ ...axis, minThumb: -1 }), RangeError)
  assert.throws(() => setup({ margin: -2 }), RangeError)
})

test('interior checks never touch content and both axes share one read until invalidated', () => {
  let reads = 0
  const content = new Rectangle(0, 0, 1200, 1800)
  const { bars, camera } = setup({ bounds: () => { reads++; return content } })
  for (let i = 0; i < 200; i++) bars.pointermove({ x: i, y: 200 })
  assert.equal(reads, 0)
  const v = bars.geometry('vertical')
  assert.equal(bars.needed('horizontal'), true)
  assert.equal(bars.geometry('vertical'), v)
  assert.ok(Object.isFrozen(v.track))
  bars.pointermove(v.track.center)
  assert.equal(bars.geometry('vertical').track.width, 10)
  bars.pointerleave()
  assert.equal(bars.geometry('vertical').track.width, 6)
  camera.set(2, new Point(-40, 0))
  assert.equal(bars.bounds().x, -250)
  bars.resize(640, 480)
  assert.equal(bars.geometry('horizontal').track.width, 616)
  assert.equal(reads, 1)
  content.height = 100
  bars.invalidate()
  assert.equal(bars.needed('vertical'), false)
  assert.equal(bars.needed('horizontal'), true)
  assert.equal(reads, 2)
})

test('empty, tiny and fully visible scenes leave the pointer to the editor', () => {
  for (const bounds of [null, Rectangle.ZERO, new Rectangle(10, 10, 200, 200)]) {
    const { bars } = setup({ bounds: () => bounds })
    assert.equal(bars.pointerdown({ x: 791, y: 100 }), false)
    assert.equal(bars.needed('horizontal'), false)
  }
  const { bars } = setup()
  for (const size of [0, 1, 24, 40]) {
    bars.resize(size, size)
    const { track, thumb } = bars.geometry('horizontal')
    assert.ok(thumb.width <= track.width && track.width <= size)
    assert.equal(bars.hitTest(track.center), null)
  }
})

test('wider hit targets do not change the visual thumb or jump when grabbing beside it', () => {
  const { bars, camera } = setup({ hitSize: 18 })
  const { thumb } = bars.geometry('vertical')
  assert.equal(thumb.width, 6)
  assert.equal(bars.pointerdown({ x: 778, y: thumb.center.y }), true)
  assert.equal(camera.pan.y, 0)
  assert.equal(bars.pointerdown(thumb.center), false)
  assert.equal(bars.pointerup(), true)
  assert.equal(bars.pointerup(), false)
})

for (const axis of ['horizontal', 'vertical']) {
  test(axis + ' drag uses the initial world range and preserves the other coordinate', () => {
    const { bars, camera } = setup()
    camera.set(2, new Point(-40, -60))
    const initial = camera.pan
    const h = axis === 'horizontal'
    const { thumb, track } = bars.geometry(axis)
    const start = thumb.center
    const at = delta => h ? new Point(start.x + delta, start.y) : new Point(start.x, start.y + delta)
    const bounds = bars.bounds()
    const travel = h ? track.width - thumb.width : track.height - thumb.height
    const range = h ? bounds.width - 400 : bounds.height - 300
    assert.ok(bars.pointerdown(start))
    bars.pointermove(at(-80))
    assert.equal(bars.bounds(), bounds)
    bars.pointermove(at(80))
    const expected = (h ? initial.x : initial.y) - 2 * 80 * range / travel
    assert.ok(Math.abs((h ? camera.pan.x : camera.pan.y) - expected) < 1e-8)
    assert.equal(h ? camera.pan.y : camera.pan.x, h ? initial.y : initial.x)
    bars.pointermove(at(10000))
    assert.equal(h ? camera.pan.x : camera.pan.y, -2 * (h ? bounds.right - 400 : bounds.bottom - 300))
    assert.ok(bars.cancel())
    assert.deepEqual(camera.pan, initial)
    assert.equal(bars.active, null)
  })
}

test('a track jump can be cancelled or dragged immediately, resize terminates capture', () => {
  const { bars, camera } = setup()
  const point = new Point(770, 590)
  assert.ok(bars.pointerdown(point))
  assert.equal(camera.pan.x, -3700)
  bars.pointermove(new Point(740, 590))
  assert.ok(camera.pan.x > -3700)
  bars.cancel()
  assert.equal(camera.pan.x, 0)
  bars.pointerdown(point)
  bars.resize(600, 400)
  assert.equal(bars.active, null)
  assert.equal(camera.pan.x, -3700)
})
