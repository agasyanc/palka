import test from 'node:test'
import assert from 'node:assert/strict'
import { RenderLayers } from 'palka/rendering'

test('layers share a frame in registration order and coalesce updates per view', () => {
  const layers = new RenderLayers()
  const other = new RenderLayers()
  const calls = []
  const frame = {}
  const art = { render(view) { assert.equal(view, frame); calls.push('art') } }
  const ui = { render(view) { assert.equal(view, frame); calls.push('ui') } }
  layers.add(art)
  layers.add(ui)
  other.add(art)
  assert.throws(() => layers.add(ui), /already registered/)
  layers.render(frame)
  layers.render(frame)
  layers.invalidate(ui)
  layers.invalidate(ui)
  layers.render(frame)
  other.render(frame)
  layers.invalidate()
  layers.render(frame)
  assert.deepEqual(calls, ['art', 'ui', 'ui', 'art', 'art', 'ui'])
})

test('invalidation during drawing survives even for a pending layer', () => {
  const layers = new RenderLayers()
  const second = { render(log) { log.push(2) } }
  layers.add({ render(log) { log.push(1); layers.invalidate(second) } })
  layers.add(second)
  const log = []
  layers.render(log)
  layers.render(log)
  layers.render(log)
  assert.deepEqual(log, [1, 2, 2])
})

test('removal is immediate, replacement starts next frame and stale disposers are safe', () => {
  const layers = new RenderLayers()
  const layer = { render(log) { log.push(2) } }
  layers.add({ render(log) { log.push(1); layers.remove(layer); layers.add(layer) } })
  const stop = layers.add(layer)
  const log = []
  layers.render(log)
  assert.deepEqual(log, [1])
  stop()
  layers.render(log)
  assert.deepEqual(log, [1, 2])
})

test('errors preserve failed and unvisited work without replaying successful layers', () => {
  const layers = new RenderLayers()
  const log = []
  let fail = true
  layers.add({ render() { log.push(1) } })
  layers.add({ render() { log.push(2); if (fail) throw new Error('draw') } })
  layers.add({ render() { log.push(3) } })
  assert.throws(() => layers.render(), /draw/)
  fail = false
  layers.render()
  assert.deepEqual(log, [1, 2, 2, 3])
})
