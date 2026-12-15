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

test('cancel delegates to the current tool and preserves temporary holds', () => {
  const context = { editing: true }
  const pen = { name: 'pen' }
  const hand = { name: 'hand', cancel(ctx) {
    assert.equal(ctx, context)
    if (!ctx.editing) return false
    ctx.editing = false
    return true
  } }
  const tools = new Tools(context, [pen, hand])
  assert.equal(tools.cancel(), false)
  const release = tools.temporary(hand)
  assert.equal(tools.cancel(), true)
  assert.equal(tools.cancel(), false)
  assert.equal(tools.active, hand)
  assert.equal(tools.previous, pen)
  release()
  assert.equal(tools.active, pen)
  tools.dispose()
  assert.equal(tools.cancel(), false)
})

test('deactivation chooses how to finish pending work independently of cancel', () => {
  const calls = []
  const tools = new Tools(calls)
  assert.equal(tools.cancel(), false)
  tools.register({ name: 'text', cancel: () => calls.push('cancel'), deactivate: () => calls.push('commit') })
  tools.register({ name: 'move' })
  tools.activate('text')
  tools.activate('move')
  assert.deepEqual(calls, ['commit'])
})

test('disposal clears active and previous tools and invalidates holds even if deactivation fails', () => {
  const { tools, log } = setup()
  const failure = new Error('failed to deactivate')
  let calls = 0
  const remove = tools.register({
    name: 'broken',
    deactivate() {
      calls++
      tools.dispose()
      throw failure
    }
  })
  const hand = tools.temporary('hand')
  const broken = tools.temporary('broken')
  assert.equal(tools.previous.name, 'hand')
  assert.throws(() => tools.dispose(), error => error === failure)
  assert.equal(tools.active, null)
  assert.equal(tools.previous, null)
  assert.deepEqual(tools.items, [])
  hand()
  broken()
  remove()
  tools.dispose()
  assert.equal(calls, 1)
  assert.equal(tools.active, null)
  assert.equal(tools.activate('move'), false)
  assert.equal(tools.cancel(), false)
  assert.deepEqual(log, ['+move', '-move', '+hand', '-hand'])
})
