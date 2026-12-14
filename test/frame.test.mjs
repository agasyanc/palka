import test from 'node:test'
import assert from 'node:assert/strict'
import { FrameScheduler } from 'palka/frame'

function frames() {
  let id = 0
  const queue = new Map()
  return {
    requestAnimationFrame(fn) { queue.set(id, fn); return id++ },
    cancelAnimationFrame(key) { queue.delete(key) },
    tick() {
      const callbacks = [...queue.values()]
      queue.clear()
      for (const fn of callbacks) fn()
    }
  }
}

test('repeated requests share one frame and a request during draw goes to the next', () => {
  const source = frames()
  let draws = 0
  const scheduler = new FrameScheduler(() => {
    if (++draws === 1) scheduler.request()
  }, source)
  scheduler.request()
  scheduler.request()
  assert.equal(draws, 0)
  source.tick()
  assert.equal(draws, 1)
  source.tick()
  source.tick()
  assert.equal(draws, 2)
})

test('immediate rendering replaces a queued frame, including handle zero', () => {
  const source = frames()
  let draws = 0
  const scheduler = new FrameScheduler(() => draws++, source)
  scheduler.request()
  scheduler.renderNow()
  assert.equal(draws, 1)
  source.tick()
  assert.equal(draws, 1)
  scheduler.renderNow()
  assert.equal(draws, 2)
})

test('cancel is reusable, destroy is final and views are independent', () => {
  const source = frames()
  const log = []
  const a = new FrameScheduler(() => log.push('a'), source)
  const b = new FrameScheduler(() => log.push('b'), source)
  a.request()
  b.request()
  a.cancel()
  source.tick()
  a.request()
  b.request()
  b.destroy()
  b.destroy()
  b.request()
  b.renderNow()
  source.tick()
  assert.deepEqual(log, ['b', 'a'])
})

test('a failed draw does not block future frames', () => {
  const source = frames()
  let attempts = 0
  const scheduler = new FrameScheduler(() => {
    if (++attempts === 1) throw Error('draw failed')
  }, source)
  scheduler.request()
  assert.throws(() => source.tick(), /draw failed/)
  scheduler.request()
  source.tick()
  assert.equal(attempts, 2)
})
