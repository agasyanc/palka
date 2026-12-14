import test from 'node:test'
import assert from 'node:assert/strict'
import { CanvasSurface, canvasScale } from 'palka/canvas'
import { surfaceMetrics } from 'palka/dom'

function setup() {
  const calls = []
  const canvas = new Proxy({ width: 0, height: 0 }, {
    set(target, key, value) {
      calls.push([key, value])
      return Reflect.set(target, key, value)
    }
  })
  const ctx = {
    canvas, globalAlpha: 0.3, globalCompositeOperation: 'copy',
    beginPath() { calls.push(['path']) },
    setTransform(...args) { calls.push(['transform', ...args]) },
    clearRect(...args) { calls.push(['clear', ...args]) },
    fillRect(...args) { calls.push(['fill', this.fillStyle, ...args]) }
  }
  return { calls, canvas, ctx, surface: new CanvasSurface(ctx) }
}

test('resizing preserves an unchanged buffer and supports layout controlled by CSS', () => {
  const { calls, canvas, surface } = setup()
  canvas.style = { width: '100%', height: 'auto' }
  calls.length = 0
  surface.resize(surfaceMetrics(80, 60, 2), { css: false })
  assert.deepEqual(canvas.style, { width: '100%', height: 'auto' })
  surface.resize(surfaceMetrics(160, 120))
  assert.deepEqual(canvas.style, { width: '160px', height: '120px' })
  surface.resize(surfaceMetrics(160, 121))
  assert.deepEqual(calls, [['width', 160], ['height', 120], ['height', 121]])
  surface.beginFrame()
  assert.deepEqual(calls.at(-1), ['transform', 1, 0, 0, 1, 0, 0])
})

test('an offscreen frame clears and paints before applying the full affine transform', () => {
  const { calls, ctx, surface } = setup()
  const size = surfaceMetrics(101.25, 82.5, 1.5)
  surface.resize(size)
  calls.length = 0
  const transform = { a: 2, b: -3, c: 4, d: 5, tx: -6, ty: 7 }
  assert.equal(surface.beginFrame(transform, '#fff'), ctx)
  const { pixelRatioX: x, pixelRatioY: y } = size
  assert.deepEqual(calls, [
    ['transform', 1, 0, 0, 1, 0, 0], ['path'],
    ['clear', 0, 0, 152, 124], ['fill', '#fff', 0, 0, 152, 124],
    ['transform', 2*x, -3*y, 4*x, 5*y, -6*x, 7*y]
  ])
  assert.equal(ctx.globalAlpha, 1)
  assert.equal(ctx.globalCompositeOperation, 'source-over')
  calls.length = 0
  surface.beginFrame()
  assert.deepEqual(calls.at(-1), ['transform', x, 0, 0, y, 0, 0])
  assert.equal(calls.some(([name]) => name === 'fill'), false)
})

test('surface snapshots preserve both rounded ratios independently of later resizes', () => {
  const { surface } = setup()
  assert.deepEqual(surface.metrics, surfaceMetrics(0, 0))
  const size = surfaceMetrics(101.25, 82.5, 1.5)
  surface.resize(size)
  const saved = surface.metrics
  assert.ok(Object.isFrozen(saved))
  assert.notEqual(saved.pixelRatioX, saved.pixelRatioY)
  size.pixelRatioX = 7
  surface.resize(surfaceMetrics(300, 200, 3))
  assert.equal(canvasScale({ a: 3 * 152 / 101.25, b: -4 * 124 / 82.5 }, saved), 5)
  assert.equal(canvasScale({ a: 0, b: -6 }, surface.metrics), 2)
  assert.equal(canvasScale({ a: 3, b: 4 }), 5)
})
