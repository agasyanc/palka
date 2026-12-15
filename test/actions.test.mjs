import test from 'node:test'
import assert from 'node:assert/strict'
import { Actions } from 'palka/actions'

test('registrations are local, ordered and safe to release more than once', () => {
  const a = new Actions(), b = new Actions()
  let changes = 0
  const stop = a.watch('change', () => changes++)
  const grid = { id: 'grid', label: 'Grid', run() {} }
  const remove = a.register(grid)
  assert.equal(b.get('grid'), undefined)
  b.register(grid)
  assert.throws(() => a.register(grid), /Duplicate/)
  assert.throws(() => a.register({ ...grid, id: ' ' }), /ID/)
  a.register({ ...grid, id: 'guides' })
  remove()
  a.register(grid)
  remove()
  assert.deepEqual([...a].map(item => item.id), ['guides', 'grid'])
  assert.equal(a.get('grid'), grid)
  assert.equal(changes, 4)
  stop()
  a.invalidate()
  assert.equal(changes, 4)
})

test('invalidation is lazy, execution checks current state and retains class receivers', () => {
  class Grid {
    id = 'grid'
    label = 'Grid'
    visible = false
    allowed = true
    reads = 0
    enabled() { this.reads++; return this.allowed }
    checked() { return this.visible }
    run() { this.visible = !this.visible }
  }
  const actions = new Actions(), grid = new Grid()
  const remove = actions.register(grid)
  actions.invalidate()
  assert.equal(grid.reads, 0)
  assert.equal(actions.enabled('grid'), true)
  grid.allowed = false
  assert.equal(actions.run('grid'), false)
  assert.equal(actions.checked('grid'), false)
  grid.allowed = true
  assert.equal(actions.run('grid'), true)
  assert.equal(actions.checked('grid'), true)
  remove()
  assert.equal(actions.enabled('grid'), false)
  assert.equal(actions.checked('grid'), false)
  assert.equal(actions.run('grid'), false)
})

test('async actions start immediately and errors propagate to the caller', async () => {
  const actions = new Actions()
  let started = false
  actions.register({ id: 'save', label: 'Save', async run() { started = true } })
  actions.register({ id: 'sync', label: 'Sync', run() { throw Error('sync') } })
  actions.register({ id: 'fail', label: 'Fail', async run() { throw Error('fail') } })
  const pending = actions.run('save')
  assert.equal(started, true)
  assert.equal(await pending, true)
  assert.equal(actions.enabled('save'), true)
  assert.equal(actions.checked('save'), false)
  assert.throws(() => actions.run('sync'), /sync/)
  await assert.rejects(actions.run('fail'), /fail/)
})
