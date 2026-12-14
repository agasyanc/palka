import test from 'node:test'
import assert from 'node:assert/strict'
import { observeSurface, surfaceMetrics } from 'palka/dom'

test('fractional layout and density map both edges to whole buffer pixels', () => {
  const size = surfaceMetrics(101.25, 82.5, 1.5)
  assert.deepEqual([size.pixelWidth, size.pixelHeight], [152, 124])
  assert.ok(Math.abs(size.width * size.pixelRatioX - 152) < 1e-10)
  assert.ok(Math.abs(size.height * size.pixelRatioY - 124) < 1e-10)
  assert.equal(surfaceMetrics(0, 0, 2).pixelRatioX, 2)
  assert.throws(() => surfaceMetrics(10, 10, 0), RangeError)
})

test('density changes rearm the listener and disposing stops all observers', () => {
  let media, frame, pending, disconnected
  const view = {
    devicePixelRatio: 1,
    matchMedia() { return media = new EventTarget() },
    requestAnimationFrame(fn) { frame = fn; return 42 },
    cancelAnimationFrame(id) { assert.equal(id, 42); frame = null },
    ResizeObserver: class {
      constructor(fn) { pending = fn }
      observe() {}
      disconnect() { disconnected = true }
    }
  }
  const host = { ownerDocument: { defaultView: view }, getBoundingClientRect: () => ({ width: 100, height: 50 }) }
  const widths = []
  const stop = observeSurface(host, size => widths.push(size.pixelWidth))
  frame()
  pending()
  for (const ratio of [2, 1.25]) {
    view.devicePixelRatio = ratio
    media.dispatchEvent(new Event('change'))
  }
  stop()
  view.devicePixelRatio = 3
  media.dispatchEvent(new Event('change'))
  assert.deepEqual(widths, [100, 200, 125])
  assert.ok(disconnected)
  assert.equal(frame, null)
})
