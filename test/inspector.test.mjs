import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Inspector } from 'palka/inspector'

function clock() {
  const jobs = new Map()
  let key = 0
  return {
    requestAnimationFrame(fn) { jobs.set(key, fn); return key++ },
    cancelAnimationFrame(id) { jobs.delete(id) },
    get size() { return jobs.size },
    tick() { const batch = [...jobs.values()]; jobs.clear(); batch.forEach(fn => fn()) }
  }
}

test('one current context, refresh wins, requests during update wait for another frame', () => {
  const frames = clock()
  let contexts = 0
  const inspector = new Inspector(() => ({ pass: ++contexts }), { frames })
  const log = []
  inspector.register('a', {
    matches(c) { log.push(['matches', c]); return true },
    bind(c) { log.push(['bind', c]) },
    update(c) { log.push(['update', c]); if (c.pass === 1) { inspector.update(); inspector.flush() } }
  })
  inspector.update()
  inspector.refresh()
  assert.equal(frames.size, 1)
  inspector.flush()
  assert.equal(contexts, 1)
  assert.equal(log[0][1], log[2][1])
  frames.tick()
  assert.deepEqual(log.map(([action]) => action), ['matches', 'bind', 'update', 'update'])
  assert.equal(contexts, 2)
  assert.equal(frames.size, 0)
})

test('manual scheduling, stable order, previous targets and idempotent removal', () => {
  let target = 1
  const changes = [], log = []
  const inspector = new Inspector(() => target, {
    frames: null, rank: (id, c) => c > 1 && id === 'b' ? -1 : 0,
    onChange: ids => changes.push(ids)
  })
  const section = {
    matches: c => c < 3, bind: (c, old) => log.push([c, old]),
    update() {}, unbind: old => log.push(['release', old])
  }
  const remove = inspector.register('a', section)
  assert.throws(() => inspector.register('a', section), /Duplicate/)
  inspector.register('b', { matches: () => true, update() {} })
  inspector.flush()
  assert.throws(() => inspector.activeIds.reverse())
  target++
  inspector.refresh(); inspector.flush()
  target++
  inspector.refresh(); inspector.flush()
  assert.deepEqual(changes, [['a','b'], ['b','a'], ['b']])
  assert.deepEqual(log, [[1, undefined], [2, 1], ['release', 2]])
  remove()
  target = 1
  inspector.register('a', section)
  remove()
  inspector.flush()
  assert.deepEqual(inspector.activeIds, ['b', 'a'])
})

test('suspension releases old bindings, skips reads and resumes from current data', () => {
  const frames = clock(), log = []
  let value = 1
  const inspector = new Inspector(() => { log.push(value); return value }, { frames })
  inspector.register('a', { matches: () => true, update() {}, unbind: c => log.push(-c) })
  frames.tick()
  inspector.update()
  inspector.suspend(); inspector.suspend()
  value = 2
  inspector.update(); inspector.refresh(); inspector.flush()
  assert.equal(frames.size, 0)
  assert.deepEqual(log, [1, -1])
  value = 3
  inspector.resume(); inspector.resume()
  frames.tick()
  inspector.refresh()
  inspector.destroy(); inspector.destroy()
  inspector.resume(); inspector.update(); inspector.flush()
  assert.deepEqual(log, [1, -1, 3, -3])
  assert.equal(frames.size, 0)
  assert.deepEqual(inspector.activeIds, [])
  assert.throws(() => inspector.register('x', {}), /destroyed/)
})
