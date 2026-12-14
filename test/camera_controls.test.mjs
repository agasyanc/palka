import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera, CameraControls } from 'palka/camera'
import { Point, Rectangle } from 'palka/geometry'

const at = (screenX, screenY) => ({ screenX, screenY })

test('wheel modes use local deltas and preserve the zoom anchor', () => {
  const view = new Camera()
  const controls = new CameraControls(view, { wheelPanScale: 0.5, wheelZoomStep: 0.2 })
  controls.wheel({ ...at(0, 0), deltaY: 10 }, 'horizontal')
  controls.wheel({ ...at(0, 0), deltaX: 4, deltaY: 6 })
  assert.deepEqual(view.pan, new Point(-7, -3))
  const anchor = view.toWorld(33, 17)
  controls.wheel({ ...at(33, 17), deltaY: -100 }, 'zoom')
  assert.equal(view.zoom, 1.2)
  assert.deepEqual(view.toWorld(33, 17), anchor)
  controls.wheel({ ...at(33, 17), deltaY: 100 }, 'zoom')
  assert.equal(view.zoom, 0.96)
})

test('drag pans in screen units including the final release and cancel keeps applied movement', () => {
  const view = new Camera({ zoom: 4 })
  const controls = new CameraControls(view)
  controls.begin('pan', at(10, 10))
  controls.move(at(12, 14))
  controls.end(at(14, 17))
  assert.deepEqual(view.pan, new Point(4, 7))
  controls.begin('pan', at(0, 0))
  controls.move(at(2, 1))
  assert.ok(controls.cancel())
  controls.end(at(90, 90))
  assert.deepEqual(view.pan, new Point(6, 8))
})

test('reverse zoom box previews and completes in world coordinates without changing the camera', () => {
  const view = new Camera({ zoom: 2, pan: new Point(10, 20) })
  const controls = new CameraControls(view)
  controls.begin('zoom', at(50, 60))
  controls.move(at(20, 40))
  assert.deepEqual(controls.zoomBox, new Rectangle(5, 10, 15, 10))
  assert.deepEqual(controls.end(at(10, 30)), new Rectangle(0, 5, 20, 15))
  assert.equal(controls.zoomBox, null)
  assert.equal(view.zoom, 2)
})

test('click threshold uses screen units and cancelled zoom ignores release', () => {
  const view = new Camera({ zoom: 10 })
  const controls = new CameraControls(view)
  controls.begin('zoom', at(0, 0))
  assert.deepEqual(controls.end(at(3, 4)), new Rectangle(0, 0, 0.3, 0.4))
  controls.begin('zoom', at(0, 0))
  assert.equal(controls.end(at(3, 3), 0.5), null)
  assert.equal(view.zoom, 5)
  assert.deepEqual(view.toWorld(3, 3), new Point(0.3, 0.3))
  controls.begin('zoom', at(0, 0))
  controls.cancel()
  assert.equal(controls.cancel(), false)
  assert.equal(controls.end(at(1, 1)), null)
  assert.equal(view.zoom, 5)
  assert.throws(() => new CameraControls(view, { wheelZoomStep: 1 }), RangeError)
})
