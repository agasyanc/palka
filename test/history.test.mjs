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

test('run records one edit before releasing targets and skips unchanged edits', () => {
  const history = new History(), a = counter(), b = counter()
  const tx = new Transaction()
  history.watch('record', () => assert.equal(tx.initialSnapshot(a).values[0], 0))
  const change = tx.run(history, [a, b], () => { a.value++; b.value++ })
  assert.equal(history.current, change)
  assert.equal(tx.initialSnapshot(a), undefined)
  assert.equal(tx.run(history, [a], () => {}), null)
  history.undo()
  assert.deepEqual([a.value, b.value, history.canUndo], [0, 0, false])
  history.redo()
  assert.deepEqual([a.value, b.value], [1, 1])
})

test('run restores failed edits and snapshot failures, preserves redo and releases holds', () => {
  let held = false
  class Held extends Transaction {
    prepare() { held = true }
    discard() { super.discard(); held = false }
  }
  const history = new History(), tx = new Held(), a = counter()
  tx.run(history, [a], () => a.value++)
  history.undo()
  const snapshot = a.captureSnapshot
  a.captureSnapshot = function () {
    if (this.value === 2) throw Error('snapshot')
    return snapshot.call(this)
  }
  for (const edit of [
    () => { a.value++; throw Error('edit') },
    () => { a.value = 2 },
    () => { a.value++; tx.run(history, [a], () => {}) },
    async () => { a.value++ }
  ]) {
    assert.throws(() => tx.run(history, [a], edit), /edit|snapshot|already active|synchronous/)
    assert.equal(a.value, 0)
    assert.equal(held, false)
  }
  history.redo()
  assert.equal(a.value, 1)
  tx.begin([a])
  a.value++
  assert.throws(() => tx.run(history, [], () => {}), /already active/)
  tx.cancel()
  assert.equal(a.value, 1)
})

test('record errors release snapshots without reverting an appended change', () => {
  const history = new History(), tx = new Transaction(), a = counter()
  const sink = { record(change) { history.record(change); throw Error('listener') } }
  assert.throws(() => tx.run(sink, [a], () => a.value++), /listener/)
  assert.equal(a.value, 1)
  assert.equal(tx.initialSnapshot(a), undefined)
  history.undo()
  assert.equal(a.value, 0)
})

test('combine preserves single command identity and custom macro behavior', () => {
  class Group extends MacroCommand {}
  const history = new History(), tx = new Transaction(), a = counter()
  const first = tx.run(null, [a], () => a.value++)
  const second = tx.run(null, [a], () => a.value++)
  assert.equal(history.canUndo, false)
  assert.equal(Group.combine([null]), null)
  assert.equal(Group.combine([null, first]), first)
  const group = Group.combine([first, null, second])
  assert.ok(group instanceof Group)
  history.record(group)
  history.undo()
  assert.equal(a.value, 0)
  history.redo()
  assert.equal(a.value, 2)
})

test('a caught begin inside run preserves the original undo snapshot', () => {
  const tx = new Transaction(), history = new History(), a = counter()
  a.value = 1
  tx.run(history, [a], () => {
    a.value = 2
    assert.throws(() => tx.begin([a]), /already active/)
    assert.equal(tx.initialSnapshot(a).values[0], 1)
    a.value = 3
  })
  history.undo()
  assert.equal(a.value, 1)
  assert.equal(history.canUndo, false)
  history.redo()
  assert.equal(a.value, 3)
})

test('manual lifecycle calls during run cannot replace, publish or release its snapshots', () => {
  const tx = new Transaction(), history = new History(), a = counter()
  for (const nested of [
    () => tx.begin([a]), () => tx.commit(history), () => tx.cancel(),
    () => tx.discard(), () => tx.createChangeCommand()
  ]) {
    assert.throws(() => tx.run(null, [a], () => {
      a.value = 2
      nested()
    }), /already active/)
    assert.equal(a.value, 0)
    assert.equal(tx.initialSnapshot(a), undefined)
    assert.equal(history.canUndo, false)
  }
  tx.run(history, [a], () => a.value++)
  assert.equal(a.value, 1)
})

test('run protects setup and history callbacks and remains reusable after failed setup', () => {
  const tx = new Transaction(), history = new History(), a = counter()
  const capture = a.captureSnapshot
  a.captureSnapshot = () => { tx.begin([]); return { values: [0] } }
  assert.throws(() => tx.run(history, [a], () => {}), /already active/)
  a.captureSnapshot = capture
  tx.run({ record(change) {
    assert.throws(() => tx.begin([]), /already active/)
    history.record(change)
  } }, [a], () => a.value++)
  history.undo()
  assert.equal(a.value, 0)
})

test('a manual preview can still restart with different targets', () => {
  const tx = new Transaction(), a = counter(), b = counter()
  tx.begin([a])
  a.value = 1
  tx.begin([b])
  b.value = 2
  tx.cancel()
  assert.equal(a.value, 1)
  assert.equal(b.value, 0)
})
