import test from 'node:test'
import assert from 'node:assert/strict'
import { Watcher } from 'palka/events'

test('views subscribe independently and can disconnect during delivery', () => {
  const events = new Watcher()
  const seen = []
  events.watch('update', value => { seen.push(value); disconnect() })
  const disconnect = events.watch(['update', 'select'], () => seen.push('closed'))
  events.fire('update', 1)
  events.fire('select')
  events.fire('update', 2)
  assert.deepEqual(seen, [1, 2])
})

test('nested batches keep individual membership changes and coalesce redraws', () => {
  const events = new Watcher()
  const seen = []
  for (const kind of ['add', 'update']) {
    events.watch(kind, value => seen.push([kind, value]))
  }
  Watcher.batch([events], () => {
    events.fire('add', 'a')
    events.batch(() => {
      events.fire('update', 1)
      events.fire('add', 'b')
      events.fire('update', 2)
    })
    assert.deepEqual(seen, [])
  }, ['add'])
  assert.deepEqual(seen, [['add', 'a'], ['update', 2], ['add', 'b']])
})

test('batch delivers pending events and resumes after an exception', () => {
  const events = new Watcher()
  const seen = []
  events.watch('update', value => seen.push(value))
  assert.throws(() => events.batch(() => { events.fire('update', 1); throw Error('failed') }))
  events.fire('update', 2)
  assert.deepEqual(seen, [1, 2])
})

test('inner preserved events keep their order between coalesced outer events', () => {
  const events = new Watcher()
  const seen = []
  events.watch('add', value => seen.push(value))

  events.batch(() => {
    events.fire('add', 'before')
    Watcher.batch([events], () => {
      events.fire('add', 'a')
      events.fire('add', 'b')
    }, ['add'])
    events.fire('add', 'after')
    events.fire('add', 'latest')
    assert.deepEqual(seen, [])
  })

  assert.deepEqual(seen, ['before', 'a', 'b', 'latest'])
})
