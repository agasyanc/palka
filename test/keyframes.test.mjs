import { numberConstraint } from 'palka/number'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Property, PropertyBinding, ValueType } from 'palka/properties'
import { Expression, Track, PropertyAddress, Interpolator, EvaluationContext } from 'palka/animation'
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

test('binding edits raw keys while frames see dependent expressions throughout the gesture and history', () => {
  const { editor, history, gesture, field, begin } = setup([a])
  let calls = 0
  const expressions = [
    new Expression(address(a), (value, ctx) => { calls++; return value * ctx.environment.gain }),
    new Expression(address(b), (value, ctx) => value + ctx.read(address(a), a))
  ]
  const frame = (gain = 2) => editor.frame({ expressions, environment: { gain } })
  const read = ctx => ctx.read(address(b), b)
  const events = []
  for (const event of ['preview', 'change']) editor.watch(event, () => events.push([event, read(frame())]))
  const original = frame()
  assert.equal(read(original), 42)
  assert.equal(original.read(address(a), a), 40)
  assert.equal(calls, 1)
  begin()
  gesture.update(5)
  const captured = frame()
  assert.equal(captured.base(address(a), a), 25)
  assert.deepEqual(field.read(), {state:'uniform', value:25})
  assert.equal(read(frame(3)), 77)
  assert.equal(editor.track(address(a)), track)
  gesture.update(7)
  gesture.cancel()
  assert.equal(history.canUndo, false)
  assert.equal(read(captured), 52)
  assert.equal(read(frame()), 42)
  begin()
  gesture.update(8)
  gesture.commit()
  assert.equal(editor.track(address(a)).sample(1), 28)
  assert.equal(editor.track(address(b)), undefined)
  const committed = frame()
  history.undo()
  assert.equal(history.canUndo, false)
  assert.equal(read(committed), 58)
  assert.equal(read(frame()), 42)
  history.redo()
  assert.equal(read(frame()), 58)
  assert.deepEqual(events, [
    ['preview',52], ['preview',56], ['preview',42], ['preview',58],
    ['change',58], ['change',42], ['change',58]
  ])
  assert.equal(a.x, 1)
  assert.equal(b.x, 2)
})

test('time-shifted dependencies see the same interpolated curve before and after commit', () => {
  const { editor, history, gesture, begin } = setup([a])
  const delay = new Expression(address(b), (_, ctx) => ctx.at(ctx.time - .5).read(address(a), a))
  const frame = () => editor.frame({ expressions: [delay] })
  begin()
  gesture.update(10)
  const saved = frame()
  assert.equal(saved.read(address(b), b), 20)
  assert.equal(editor.track(address(a)).sample(.5), 15)
  gesture.commit()
  assert.equal(frame().read(address(b), b), 20)
  history.undo()
  assert.equal(frame().read(address(b), b), 15)
  assert.equal(saved.at(1.5).read(address(a), a), 30)
  history.redo()
  assert.equal(frame().at(1.5).read(address(a), a), 30)
})

test('raw reads share samples and seeking discards a draft without changing a captured frame', () => {
  let count = 0
  const counted = new Track(address(a), track.keys, new Interpolator((x,y,t) => { count++; return x+(y-x)*t }))
  const editor = new KeyframeEditor(new History(), [counted])
  editor.seek(1)
  assert.equal(editor.read(address(a), a), 20)
  const edit = editor.edit(add => add(address(a), a, (value, delta) => value + delta))
  assert.equal(count, 1)
  edit.begin()
  edit.update(9)
  const saved = editor.frame()
  editor.seek(.5)
  edit.commit()
  assert.equal(editor.read(address(a), a), 15)
  assert.equal(saved.read(address(a), a), 29)
  assert.equal(editor.track(address(a)), counted)
})

test('new tracks infer the type rule across preview, cancel, commit, undo and redo', () => {
  const at = new PropertyAddress('a', new Property('x', ValueType.number, item => item.x))
  const history = new History()
  const editor = new KeyframeEditor(history)
  const options = { expressions: [new Expression(at, value => value * 2)] }
  const midpoint = () => editor.frame(options).at(1).read(at, a)
  const set = (value, rule) => {
    const edit = editor.edit(add => add(at, a, (_, next) => next, rule))
    edit.begin()
    edit.update(value)
    return edit
  }
  set(10).commit()
  editor.seek(2)
  const preview = set(30)
  assert.equal(midpoint(), 40)
  preview.cancel()
  assert.equal(midpoint(), 20)
  set(30).commit()
  assert.equal(editor.track(at).sample(1), 20)
  assert.equal(midpoint(), 40)
  history.undo()
  assert.equal(midpoint(), 20)
  history.redo()
  assert.equal(midpoint(), 40)
  history.undo()
  history.undo()
  assert.equal(editor.track(at), undefined)
  set(30, {interpolator:Interpolator.step()}).commit()
  editor.seek(0)
  set(10).commit()
  assert.equal(midpoint(), 20)
  assert.equal(a.x, 1)
})

test('normalized previews and history keep unrounded keys through commit, cancel, undo and redo', () => {
  const prop = new Property('copies', ValueType.number, p => p.x,
    {normalize:numberConstraint({min:1, max:5, round:'nearest'})})
  const at = new PropertyAddress(a.id, prop)
  const history = new History()
  const editor = new KeyframeEditor(history)
  const field = editor.bind(prop, () => [a], {address:() => at, apply:(start,delta) => start + delta})
  const gesture = new InteractionController()
  const options = {expressions:[new Expression(at, v => v * 2)]}
  const render = () => editor.frame(options).read(at, a)
  gesture.begin(field.createEdit())
  gesture.update(10)
  assert.equal(render(), 5)
  gesture.cancel()
  assert.equal(render(), 2)
  assert.equal(history.canUndo, false)
  gesture.begin(field.createEdit())
  gesture.update(.6)
  const preview = editor.frame(options)
  assert.deepEqual(field.read(), {state:'uniform',value:1.6})
  assert.equal(render(), 3)
  assert.equal(editor.track(at), undefined)
  gesture.commit()
  assert.equal(editor.track(at).sample(0), 1.6)
  assert.equal(render(), 3)
  history.undo()
  assert.equal(render(), 2)
  assert.equal(preview.read(at,a), 3)
  history.redo()
  assert.equal(render(), 3)
  assert.equal(editor.read(at,a), 1.6)
  assert.equal(a.x, 1)
})
