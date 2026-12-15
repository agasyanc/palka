import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Notifications } from 'palka/notifications'

test('notifications work without a DOM, a running clock or a shared singleton', t => {
  const timers = t.mock.method(globalThis, 'setTimeout', () => { throw new Error('unexpected timer') })
  const a = new Notifications()
  const b = new Notifications()
  for (const type of ['info', 'success', 'warning', 'error']) {
    const id = a[type]('Same message')
    assert.equal(a.get(id).type, type)
    assert.equal(a.get(id).duration, 6000)
  }
  assert.equal(a.items.length, 4)
  assert.equal(new Set(a.items.map(n => n.id)).size, 4)
  assert.deepEqual(b.items, [])
  assert.equal(timers.mock.callCount(), 0)
})

test('generated ids skip occupied keys and repeated named messages keep their position', () => {
  const notices = new Notifications()
  const first = notices.warning('Offline', { id: 'notification-1', duration: 0,
    actions: [{ label: 'Sign in', href: '/login' }] })
  const second = notices.show('Exporting', { duration: 250 })
  const exporting = notices.get(second)
  assert.notEqual(first, second)
  assert.equal(notices.success('Online', { id: first }), first)
  assert.deepEqual(notices.items, [
    { id: first, type: 'success', message: 'Online', duration: 6000, actions: [] },
    exporting
  ])
  assert.equal(notices.get(second), exporting)
})

test('patches retain actions until explicitly cleared and never invoke them', () => {
  const notices = new Notifications()
  let calls = 0
  const actions = [
    { label: 'Recover', onClick: () => { calls++ } },
    { label: 'Open backup', href: '/backup' }
  ]
  const id = notices.warning('Draft', { actions, duration: 0 })
  const original = notices.get(id)
  actions[0].label = 'Changed outside'
  actions.pop()
  assert.equal(notices.update(id, { message: 'Two drafts' }), true)
  const updated = notices.get(id)
  assert.equal(updated.actions, original.actions)
  assert.equal(updated.duration, 0)
  assert.equal(updated.actions[0].label, 'Recover')
  assert.equal(updated.actions[1].href, '/backup')
  assert.equal(calls, 0)
  updated.actions[0].onClick()
  assert.equal(calls, 1)
  notices.update(id, { type: 'success', duration: 3000, actions: [], message: 'Recovered' })
  assert.deepEqual(notices.get(id), { id, type: 'success', duration: 3000, actions: [], message: 'Recovered' })
})

test('stable immutable snapshots and equivalent actions avoid redundant changes', () => {
  const notices = new Notifications()
  let changes = 0
  const stop = notices.watch('change', () => { changes++ })
  const onClick = () => {}
  const id = notices.info('Save', { actions: [{ label: 'Retry', onClick }] })
  const before = notices.items
  const [item] = before
  assert.throws(() => before.pop(), TypeError)
  assert.throws(() => { item.message = 'Edited' }, TypeError)
  assert.throws(() => item.actions.push({}), TypeError)
  assert.throws(() => { item.actions[0].label = 'Changed' }, TypeError)
  assert.equal(notices.update(id, { actions: [{ label: 'Retry', onClick }] }), false)
  notices.info('Save', { id, actions: [{ label: 'Retry', onClick }] })
  assert.equal(notices.items, before)
  assert.equal(changes, 1)
  assert.equal(notices.update(id, { actions: [{ label: 'Retry', onClick: () => {} }] }), true)
  assert.notEqual(notices.items, before)
  assert.equal(item.actions[0].onClick, onClick)
  stop()
  notices.clear()
  assert.equal(changes, 2)
})

test('a late timeout cannot dismiss an updated or reissued notification', () => {
  const notices = new Notifications()
  const id = notices.info('Working')
  const old = notices.get(id)
  notices.update(id, { message: 'Complete' })
  const current = notices.get(id)
  assert.equal(notices.dismiss(old), false)
  assert.equal(notices.dismiss(current), true)
  assert.equal(notices.dismiss(id), false)
  assert.equal(notices.update(id, { message: 'Too late' }), false)
  assert.equal(notices.get(id), undefined)
  notices.info('Complete', { id })
  assert.equal(notices.dismiss(current), false)
  assert.equal(notices.dismiss(id), true)
})

test('watchers see the latest snapshot after nested batches and one change per clear', () => {
  const notices = new Notifications()
  const seen = []
  notices.watch('change', () => seen.push(notices.items.map(n => n.message)))
  notices.batch(() => {
    const id = notices.info('Loading')
    notices.batch(() => notices.update(id, { message: 'Ready' }))
    notices.warning('Offline')
  })
  notices.clear()
  notices.clear()
  assert.deepEqual(seen, [['Ready', 'Offline'], []])
})

test('invalid input leaves the previous snapshot and listeners untouched', () => {
  const notices = new Notifications()
  const id = notices.info('Original')
  const initial = notices.items
  let changes = 0
  notices.watch('change', () => { changes++ })
  for (const duration of [NaN, Infinity, -1]) assert.throws(() => notices.update(id, { duration }), RangeError)
  for (const action of [{ label: 'Missing' }, { label: '', href: '/' },
    { label: 'Both', href: '/', onClick() {} }, { label: 'Empty', href: ' ' }]) {
    assert.throws(() => notices.update(id, { actions: [action] }), TypeError)
  }
  assert.throws(() => notices.info('   '), TypeError)
  assert.throws(() => notices.show('Invalid', { id: '' }), TypeError)
  assert.throws(() => notices.update(id, { type: 'unknown' }), TypeError)
  assert.equal(notices.items, initial)
  assert.equal(changes, 0)
})
