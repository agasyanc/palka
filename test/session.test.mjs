import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorSession } from 'palka/session'

test('two views can share a document and release the same extension independently', () => {
  const document = new EventTarget()
  const a = new EditorSession(document), b = new EditorSession(document)
  let calls = 0
  const listen = (target, signal) => {
    target.addEventListener('change', () => calls++, { signal })
  }
  const remove = a.use(listen)
  b.use(listen)
  document.dispatchEvent(new Event('change'))
  assert.equal(calls, 2)
  remove()
  remove()
  assert.equal(a.signal.aborted, false)
  a.dispose()
  document.dispatchEvent(new Event('change'))
  assert.equal(calls, 3)
  b.dispose()
  document.dispatchEvent(new Event('change'))
  assert.equal(calls, 3)
})

test('release in reverse order exactly once even after failures or recursive disposal', () => {
  const session = new EditorSession([])
  session.use(log => () => { log.push(1) })
  session.use(log => () => { log.push(2); throw Error('cleanup') })
  session.use((log, signal) => () => {
    assert.ok(session.signal.aborted && signal.aborted)
    log.push(3)
    session.dispose()
  })
  assert.throws(() => session.dispose(), /cleanup/)
  session.dispose()
  assert.deepEqual(session.context, [3, 2, 1])
  assert.throws(() => session.use(() => {}), /closed/)
})

test('failed setup aborts only that binding', () => {
  const session = new EditorSession({})
  let failed, active
  session.use((_, signal) => { active = signal })
  assert.throws(() => session.use((_, signal) => {
    failed = signal
    throw Error('setup')
  }), /setup/)
  assert.ok(failed.aborted)
  assert.equal(active.aborted, false)
  session.dispose()
  assert.ok(active.aborted)
})

test('closing during setup releases the returned cleanup immediately', () => {
  const session = new EditorSession({})
  let count = 0
  const remove = session.use(() => {
    session.dispose()
    return () => { count++ }
  })
  remove()
  assert.equal(count, 1)
})
