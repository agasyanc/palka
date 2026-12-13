import test from 'node:test'
import assert from 'node:assert/strict'
import { Watcher } from 'palka/events'
import { History, Transaction, MacroCommand, ChangeCommand } from 'palka/history'

function counter() {
  return {
    value: 0,
    captureSnapshot() { return { values: [this.value] } },
    applySnapshot(state) { this.value = state.values[0] }
  }
}

test('a gesture records only changed objects and preserves later independent changes', () => {
  const history = new History()
  assert.ok(history instanceof Watcher)
  const tx = new Transaction()
  const a = counter(), b = counter()
  tx.begin([a, b])
  a.value = 2
  tx.commit(history)
  assert.ok(history.current instanceof ChangeCommand)
  b.value = 5
  history.undo()
  assert.deepEqual([a.value, b.value], [0, 5])
  history.redo()
  assert.deepEqual([a.value, b.value], [2, 5])
})

test('preview, cancel, discard and unchanged edits create no history', () => {
  const tx = new Transaction()
  const a = counter()
  tx.begin([a])
  a.value = 2
  tx.restorePreview()
  assert.equal(a.value, 0)
  a.value = 3
  tx.cancel()
  assert.equal(a.value, 0)
  tx.begin([a])
  assert.equal(tx.createChangeCommand(), null)
  tx.begin([a])
  a.value = 4
  tx.discard()
  assert.equal(tx.createChangeCommand(), null)
  assert.equal(a.value, 4)
})

test('macros undo in reverse and failed execution leaves redo available', () => {
  const history = new History()
  const log = []
  const macro = new MacroCommand(['a','b'].map(id => ({
    execute() { log.push(id) },
    undo() { log.push('-' + id) }
  })))
  history.execute(macro)
  history.undo()
  assert.throws(() => history.execute({ execute() { throw Error('failed') }, undo() {} }))
  assert.ok(history.redo())
  history.rollback(macro)
  assert.deepEqual(log, ['a','b','-b','-a','a','b','-b','-a'])
  assert.equal(history.canRedo, false)
})

test('validation conflicts stop the whole run before any command replays', () => {
  const history = new History()
  let blocked = false
  let count = 0
  for (const id of [1,2]) {
    history.execute({
      run: 'demo',
      validate() { if (blocked && id === 1) throw Error('blocked') },
      execute() { count++ },
      undo() { count-- }
    })
  }
  blocked = true
  assert.equal(history.undoRun('demo'), false)
  assert.equal(count, 2)
  blocked = false
  assert.ok(history.undoRun('demo'))
  assert.ok(history.redoRun('demo'))
  assert.equal(count, 2)
})

test('group and weight limits retain the most recent entry', () => {
  const history = new History()
  history.setGroupLimit('paint', 1)
  const paint = { historyGroup: 'paint', execute() {}, undo() {} }
  history.execute(paint)
  history.execute({ ...paint })
  history.undo()
  assert.equal(history.canUndo, false)
  history.redo()
  history.weightLimit = 1
  history.execute({ ...paint, historyGroup: 'other', weight: 5 })
  history.undo()
  assert.equal(history.canUndo, false)
})

test('initial snapshots are shared only for the current transaction and target', () => {
  const tx = new Transaction(), history = new History()
  const a = counter(), b = counter()
  tx.begin([a])
  const initial = tx.initialSnapshot(a)
  assert.equal(tx.initialSnapshot(b), undefined)
  a.value = 7
  assert.equal(tx.initialSnapshot(a), initial)
  assert.deepEqual(initial.values, [0])
  tx.begin([a])
  assert.deepEqual(tx.initialSnapshot(a).values, [7])
  a.value = 8
  tx.commit(history)
  assert.equal(tx.initialSnapshot(a), undefined)
  history.undo()
  assert.equal(a.value, 7)
  tx.begin([b])
  tx.cancel()
  assert.equal(tx.initialSnapshot(b), undefined)
})
