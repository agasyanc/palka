import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Property, PropertyBinding, ValueType } from 'palka/properties'
import { Track, PropertyAddress, Interpolator, EvaluationContext } from 'palka/animation'
import { KeyframeEditor } from 'palka/keyframes'
import { History } from 'palka/history'
import { InteractionController } from 'palka/interaction'

const x = new Property('x', new ValueType('number'), item => item.x)
const address = item => new PropertyAddress(item.id, x)
const a = Object.freeze({ id: 'a', x: 1 })
const b = Object.freeze({ id: 'b', x: 2 })
const track = new Track(address(a), [{ time: 0, value: 10 }, { time: 2, value: 30 }], Interpolator.linear)

function setup(items = [a,b], history = new History()) {
  const editor = new KeyframeEditor(history, [track])
  editor.seek(1)
  const field = editor.bind(x, () => items, {
    address, interpolator: Interpolator.linear, canEdit: item => !item.locked,
    apply(initial, delta, item) {
      if (item.reject) throw Error('Invalid')
      return initial + delta
    }
  })
  const values = () => [a,b].map(item => editor.read(address(item), item))
  const gesture = new InteractionController()
  const begin = () => gesture.begin(field.createEdit())
  return { editor, history, gesture, field, begin, values }
}

test('mixed selection edits once from each original value and preserves independent frames', () => {
  const selection = [a,b,a]
  const { editor, history, gesture, field, begin, values } = setup(selection)
  const original = new EvaluationContext(1, editor.tracks)
  const events = []
  for (const event of ['preview','change']) editor.watch(event, () => events.push(event))
  assert.ok(field instanceof PropertyBinding)
  assert.deepEqual(field.read(), {state:'mixed'})
  begin()
  gesture.update(3)
  gesture.update(5)
  assert.deepEqual(values(), [25,7])
  assert.deepEqual([...editor.tracks], [track])
  assert.equal(history.canUndo, false)
  selection.splice(0, 3, b)
  assert.deepEqual(field.read(), {state:'uniform',value:7})
  gesture.commit()
  assert.deepEqual(events, ['preview','preview','change'])
  assert.deepEqual(editor.track(address(a)).keys.map(k => k.value), [10,25,30])
  assert.equal(editor.track(address(b)).interpolator, Interpolator.linear)
  assert.equal(original.read(address(a), a), 20)
  const committed = new EvaluationContext(1, editor.tracks)
  assert.equal(committed.read(address(b), b), 7)
  history.undo()
  assert.deepEqual(values(), [20,2])
  assert.equal(history.canUndo, false)
  assert.equal(editor.track(address(a)), track)
  assert.equal(editor.track(address(b)), undefined)
  history.redo()
  assert.deepEqual(values(), [25,7])
  assert.deepEqual([a.x,b.x], [1,2])
})

test('cancel, returning to the sampled value and an empty gesture preserve redo', () => {
  const { history, gesture, begin, values } = setup()
  begin(); gesture.update(7); gesture.commit(); history.undo()
  begin(); gesture.update(9); gesture.cancel()
  begin(); gesture.update(6); gesture.update(0); gesture.commit()
  begin(); gesture.commit()
  assert.deepEqual(values(), [20,2])
  assert.equal(history.canUndo, false)
  assert.equal(history.canRedo, true)
})

test('replace an exact key and retain outgoing rules when splitting or undoing', () => {
  const step = Interpolator.step()
  const source = new Track(address(a), [{time:0,value:1,interpolator:step},{time:2,value:4}], Interpolator.linear)
  assert.equal(source.withKey(0,1), source)
  assert.equal(source.withKey(1,3).sample(1.5), 3)
  const history = new History()
  const editor = new KeyframeEditor(history, [source])
  const field = editor.bind(x, () => [a], {address, apply: (_,value) => value})
  const gesture = new InteractionController()
  gesture.begin(field.createEdit()); gesture.update(6); gesture.commit()
  const result = editor.track(address(a))
  assert.equal(result.keys.length, 2)
  assert.equal(result.keys[0].interpolator, step)
  assert.equal(result.sample(1), 6)
  history.undo()
  assert.equal(editor.track(address(a)), source)
})

test('seek, history and losing edit permission invalidate a running gesture', () => {
  const item = {...b}
  const { editor, field, history, gesture, begin, values } = setup([a,item])
  begin(); gesture.update(1); editor.seek(2); gesture.commit()
  assert.deepEqual(values(), [30,2])
  editor.seek(1)
  begin(); gesture.update(4); item.locked = true; gesture.commit()
  assert.equal(field.createEdit(), null)
  assert.deepEqual(values(), [20,2])
  assert.equal(history.canUndo, false)
  item.locked = false
  begin(); gesture.update(1); gesture.commit()
  begin(); gesture.update(10); history.undo(); gesture.commit()
  assert.deepEqual(values(), [20,2])
  assert.equal(history.canRedo, true)
})

test('conflicting aliases and a failing later target cannot leave a partial edit', () => {
  const item = {...b}
  const { gesture, history, begin, values } = setup([a,item])
  begin(); gesture.update(7)
  item.reject = true
  assert.throws(() => gesture.update(9), /Invalid/)
  assert.deepEqual(values(), [20,2])
  assert.equal(history.canUndo, false)
  const conflict = setup([b, {...b, x:8}])
  conflict.begin()
  assert.throws(() => conflict.gesture.update(3), /Conflicting/)
  assert.deepEqual(conflict.values(), [20,2])
})

test('a rejected command clears the draft and allows another edit', () => {
  const { begin, gesture, values } = setup([a,b], {execute() { throw Error('Rejected') }})
  begin(); gesture.update(10)
  assert.throws(() => gesture.commit(), /Rejected/)
  assert.deepEqual(values(), [20,2])
  begin(); gesture.cancel()
})

test('a custom equality rule avoids writing equivalent object values', () => {
  const history = new History()
  const editor = new KeyframeEditor(history)
  const point = new Property('point', new ValueType('point', (a,b) => a.x === b.x), p => p)
  const field = editor.bind(point, () => [a], {
    address: p => new PropertyAddress(p.id, point), apply: (_,value) => ({x:value})
  })
  const controller = new InteractionController()
  controller.begin(field.createEdit()); controller.update(1); controller.commit()
  assert.equal(history.canUndo, false)
})
