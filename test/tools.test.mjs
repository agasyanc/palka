import test from 'node:test'
import assert from 'node:assert/strict'
import { Tools } from 'palka/tools'

function setup() {
  const log = []
  const tools = new Tools(log, ['move', 'pen', 'hand', 'zoom'].map(name => ({
    name, activate(ctx) { ctx.push('+' + name) }, deactivate(ctx) { ctx.push('-' + name) }
  })))
  return { tools, log }
}

test('only the active tool leaves and observers see a completed transition', () => {
  const { tools, log } = setup()
  const changes = []
  tools.watch('activate', (next, old) => changes.push([next, old, tools.active]))
  const pen = tools.get('pen')
  assert.equal(tools.activate(pen), true)
  assert.equal(tools.activate('pen'), false)
  assert.equal(tools.activate({ name: 'pen' }), false)
  assert.equal(tools.activate('missing'), false)
  assert.deepEqual(log, ['+move', '-move', '+pen'])
  assert.deepEqual(changes, [[pen, tools.get('move'), pen]])
  assert.equal(tools.previous, tools.get('move'))
  assert.equal(tools.activateDefault(), true)
})

test('temporary holds unwind in either order and restore once', () => {
  for (const reversed of [true, false]) {
    const { tools, log } = setup()
    tools.activate('pen')
    const hand = tools.temporary('hand')
    const zoom = tools.temporary('zoom')
    if (reversed) hand()
    assert.equal(tools.active.name, 'zoom')
    zoom()
    assert.equal(tools.active.name, reversed ? 'pen' : 'hand')
    hand()
    const length = log.length
    zoom()
    hand()
    assert.equal(log.length, length)
    assert.equal(tools.active.name, 'pen')
  }
})

test('explicit choices supersede holds, even when choosing the temporary tool', () => {
  for (const name of ['pen', 'hand']) {
    const { tools } = setup()
    const release = tools.temporary('hand')
    tools.activate(name)
    release()
    assert.equal(tools.active.name, name)
  }
})

test('unavailable tools are skipped on entry and restoration', () => {
  const { tools } = setup()
  const rejected = []
  tools.watch('unavailable', tool => rejected.push(tool.name))
  tools.activate('pen')
  const release = tools.temporary('hand')
  tools.get('pen').available = false
  assert.equal(tools.activate('pen'), false)
  assert.deepEqual(rejected, ['pen'])
  release()
  assert.equal(tools.active.name, 'move')
})

test('registration, removal, stale releases and disposal', () => {
  const { tools, log } = setup()
  const extra = { name: 'extra' }
  const remove = tools.register(extra)
  assert.throws(() => tools.register(extra), /duplicate/)
  remove()
  tools.register(extra)
  remove()
  assert.equal(tools.get('extra'), extra)
  tools.activate('pen')
  const restore = tools.temporary('hand')
  tools.unregister('hand')
  restore()
  assert.equal(tools.active.name, 'pen')
  tools.unregister('pen')
  assert.equal(tools.active.name, 'move')
  assert.equal(tools.previous, null)
  tools.dispose()
  tools.dispose()
  assert.deepEqual(log.slice(-2), ['+move', '-move'])
  assert.equal(tools.active, null)
  assert.deepEqual(tools.items, [])
})

test('temporary activation can restore an empty session', () => {
  const tools = new Tools({})
  tools.register({ name: 'hand' })
  const release = tools.temporary('hand')
  release()
  assert.equal(tools.active, null)
})

test('failed activation reopens the previous tool without announcing a switch', () => {
  const { tools, log } = setup()
  tools.register({ name: 'bad', activate() { throw new Error('bad') } })
  tools.watch('activate', () => log.push('changed'))
  assert.throws(() => tools.temporary('bad'), /bad/)
  assert.equal(tools.active.name, 'move')
  assert.deepEqual(log, ['+move', '-move', '+move'])
})
