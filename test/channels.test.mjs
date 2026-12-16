import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Property, ValueType } from 'palka/properties'
import { EvaluationContext, Interpolator, PropertyAddress, PropertyChannel, Track } from 'palka/animation'
import { Color } from 'palka/color'
import { KeyframeEditor } from 'palka/keyframes'
import { InteractionController } from 'palka/interaction'
import { History } from 'palka/history'

const number = new ValueType('number')
const point = new ValueType('point')
const position = new Property('position', point, item => item.position)
const whole = new PropertyAddress('object', position, {path:['a/b', 'c']})
const x = new PropertyChannel('x', number, p => p.x)
const y = new PropertyChannel('y', number, p => p.y)
const item = Object.freeze({position: Object.freeze({x:1,y:2})})
const assemble = (_, read) => ({x:read(x), y:read(y)})
const view = reader => reader.compose(whole, item, assemble)
const line = (address, a, b, rule = Interpolator.linear) =>
  new Track(address, [{time:0,value:a}, {time:2,value:b}], rule)
const motion = line(whole, {x:10,y:20}, {x:30,y:80},
  new Interpolator((a,b,t) => ({x:a.x+20*t,y:a.y+60*t*t})))
const horizontal = line(x.address(whole), -5, 5)

test('address is independent of frame and preserves owner, property and nested IDs', () => {
  const part = x.address(whole)
  assert.equal(part, x.address(whole))
  assert.equal(part.wholeKey, whole.key)
  assert.equal(part.channel, 'x')
  assert.equal(part.property.get(item), 1)
  assert.throws(() => x.address(part), /whole/)
  assert.throws(() => new PropertyChannel(' ', number, p => p.x))
  const frame = new EvaluationContext(1,[motion])
  assert.equal(frame.read(part,item), 20)
  assert.equal(frame.at(2).read(part,item), 30)
  assert.equal(frame.at(0).read(part,item), 10)
  assert.equal(new EvaluationContext(0).read(part,item), 1)
})

test('zero overrides one channel, sibling retains easing, raw samples remain independent', () => {
  for (const tracks of [[horizontal,motion],[motion,horizontal]]) {
    const frame = new EvaluationContext(1,tracks)
    assert.deepEqual(view(frame.at(2)), {x:5,y:80})
    assert.deepEqual(view(frame), {x:0,y:35})
    assert.deepEqual(frame.read(whole,item), {x:20,y:35})
    assert.equal(frame.read(y.address(whole),item), 35)
    assert.throws(() => frame.compose(x.address(whole), item, assemble), /whole/)
  }
  assert.deepEqual(view(new EvaluationContext(1, [horizontal])), {x:0,y:2})
  assert.deepEqual(item.position, {x:1,y:2})
})

test('unrelated channels skip composition and model reads remain live', () => {
  const other = new PropertyAddress('object', position, {path:['a','b/c']})
  const frame = new EvaluationContext(1,[horizontal])
  assert.equal(frame.compose(other,item,assert.fail), item.position)
  const target = {position:{x:1,y:4}}
  assert.deepEqual(frame.compose(whole,target,assemble), {x:0,y:4})
  target.position = {x:2,y:9}
  assert.deepEqual(frame.compose(whole,target,assemble), {x:0,y:9})
})

test('multiple channel types and legacy scalar addresses coexist and sample once', () => {
  const legacy = new PropertyAddress(whole.owner, new Property(position.id,number,p => p.position.x),
    {path:whole.path, channel:'x'})
  const flag = new PropertyChannel('flag', new ValueType('boolean'), () => true)
  let calls = 0
  const frame = new EvaluationContext(1,[
    line(legacy,2,6,new Interpolator((a,b,t) => { calls++; return a+(b-a)*t })),
    new Track(flag.address(whole), [{time:0,value:false}])
  ])
  const result = frame.compose(whole,item,(_,read) => ({x:read(x), y:read(flag) ? 1 : 0}))
  assert.deepEqual(result, {x:4,y:0})
  assert.equal(frame.read(legacy,item), 4)
  assert.equal(calls,1)
})

test('color preserves the raw RGB and replaces only the selected components', () => {
  const fill = new PropertyAddress('photo', new Property('fill',new ValueType('color'),p => p.color))
  const alpha = new PropertyChannel('alpha',number,c => c.alpha)
  const red = new PropertyChannel('r',number,c => c.r)
  const original = Object.freeze(new Color(10,20,30,.8))
  const photo = {color:original}
  const frame = new EvaluationContext(1,[
    line(alpha.address(fill),0,1), line(red.address(fill),100,200),
    new Track(fill,[{time:0,value:new Color(11,22,33,.6)}])
  ])
  const color = (base,read) => new Color(read(red),base.g,base.b,read(alpha))
  assert.deepEqual(frame.compose(fill,photo,color),new Color(150,22,33,.5))
  assert.equal(frame.at(0).compose(fill,photo,color).alpha,0)
  assert.equal(frame.read(fill,photo).alpha,.6)
  assert.equal(photo.color.alpha,.8)
})

test('wrong channel and parent types fail even after a sample has been cached', () => {
  const wrong = new PropertyChannel('x',new ValueType('other'),p => p.x)
  const other = new PropertyAddress(whole.owner, new Property(position.id,new ValueType('other'),p => p.position),
    {path:whole.path})
  const frame = new EvaluationContext(0,[horizontal])
  assert.equal(view(frame).x,-5)
  assert.throws(() => frame.read(wrong.address(whole),item), /type mismatch/)
  assert.throws(() => frame.compose(other,item,assemble), /Parent type mismatch/)
})

test('keyframe preview inherits animated X, cancel, commit and undo leave the point track intact', () => {
  const history = new History()
  const editor = new KeyframeEditor(history,[motion])
  editor.seek(1)
  const part = x.address(whole)
  const field = editor.bind(part.property, () => [item], {
    address: () => part, apply: (start, delta) => start + delta
  })
  const gesture = new InteractionController()
  assert.equal(field.read().value,20)
  gesture.begin(field.createEdit())
  gesture.update(5)
  assert.deepEqual(view(editor),{x:25,y:35})
  assert.deepEqual(view(new EvaluationContext(1,editor.tracks)),{x:20,y:35})
  gesture.cancel()
  assert.deepEqual(view(editor),{x:20,y:35})
  gesture.begin(field.createEdit())
  gesture.update(-20)
  gesture.commit()
  assert.deepEqual(view(new EvaluationContext(1,editor.tracks)),{x:0,y:35})
  history.undo()
  assert.deepEqual(view(editor),{x:20,y:35})
  assert.equal(editor.track(whole),motion)
  history.redo()
  assert.deepEqual(view(editor),{x:0,y:35})
})

function dragFixture(tracks = [motion, horizontal]) {
  const history = new History()
  const editor = new KeyframeEditor(history, tracks)
  editor.seek(1)
  const controller = new InteractionController()
  const part = x.address(whole)
  const drag = (rules = {}) => editor.edit(add => {
    add(whole, item, (p, d) => d.y === 0 ? p : {x:p.x, y:p.y+d.y})
    add(part, item, (n, d) => n + d.x, rules)
  })
  return { editor, history, controller, drag, part }
}

test('one drag previews point and scalar atomically and commits one reversible command', () => {
  const { editor, history, controller, drag, part } = dragFixture()
  const events = []
  for (const event of ['preview','change']) editor.watch(event, () => events.push([event, view(editor)]))
  controller.begin(drag())
  controller.update({x:10,y:15})
  controller.update({x:90,y:65})
  assert.deepEqual(view(editor), {x:90,y:100})
  assert.deepEqual(editor.read(whole,item), {x:20,y:100})
  assert.deepEqual([...editor.tracks],[motion,horizontal])
  assert.equal(history.canUndo,false)
  controller.cancel()
  assert.deepEqual(view(editor), {x:0,y:35})
  assert.equal(history.canUndo,false)
  assert.deepEqual(events, [
    ['preview',{x:10,y:50}], ['preview',{x:90,y:100}], ['preview',{x:0,y:35}]
  ])

  events.length = 0
  controller.begin(drag())
  controller.update({x:90,y:65})
  controller.commit()
  const committed = new EvaluationContext(1, editor.tracks)
  assert.deepEqual(view(committed), {x:90,y:100})
  assert.deepEqual(editor.track(whole).sample(1),{x:20,y:100})
  assert.equal(editor.track(part).sample(1),90)
  assert.equal(history.undo(),true)
  assert.equal(history.canUndo,false)
  assert.equal(editor.track(whole),motion)
  assert.equal(editor.track(part),horizontal)
  assert.deepEqual(view(committed), {x:90,y:100})
  assert.equal(history.redo(),true)
  assert.deepEqual(events, [
    ['preview',{x:90,y:100}], ['change',{x:90,y:100}],
    ['change',{x:0,y:35}], ['change',{x:90,y:100}]
  ])
  assert.deepEqual(item.position,{x:1,y:2})
})

test('X-only movement preserves curved Y and a no-op preserves redo', () => {
  const { editor, history, controller, drag } = dragFixture()
  controller.begin(drag())
  controller.update({x:90,y:25})
  controller.update({x:90,y:0})
  controller.commit()
  assert.equal(editor.track(whole),motion)
  assert.equal(view(new EvaluationContext(1.5,editor.tracks)).y,53.75)
  history.undo()
  controller.begin(drag())
  controller.update({x:0,y:0})
  controller.commit()
  assert.equal(history.canRedo,true)
})

test('new channel starts at the animated parent and disappears with the same undo', () => {
  const { editor, history, controller, drag, part } = dragFixture([motion])
  controller.begin(drag({interpolator:Interpolator.linear}))
  controller.update({x:4,y:3})
  assert.deepEqual(view(editor),{x:24,y:38})
  controller.commit()
  assert.equal(editor.track(part).interpolator, Interpolator.linear)
  history.undo()
  assert.equal(editor.track(part),undefined)
  assert.equal(editor.track(whole),motion)
  assert.equal(history.canUndo,false)
})

test('an unchanged, untracked channel does not mask a simultaneous whole preview', () => {
  const { editor, controller, part } = dragFixture([motion])
  controller.begin(editor.edit(add => {
    add(part,item,n => n)
    add(whole,item,() => ({x:88,y:55}))
  }))
  controller.update(null)
  assert.deepEqual(view(editor), {x:88,y:55})
  controller.commit()
  assert.deepEqual(view(editor), {x:88,y:55})
  assert.equal(editor.track(part),undefined)
})

test('a late lock, a seek and an exception in the second write leave no partial patch', () => {
  const { editor, history, controller, drag, part } = dragFixture()
  let locked = true
  const rules = {canEdit: () => !locked}
  assert.equal(editor.edit(() => {}),null)
  assert.equal(drag(rules),null)
  locked = false
  controller.begin(drag(rules))
  controller.update({x:1,y:1})
  locked = true
  controller.commit()
  assert.deepEqual(view(editor), {x:0,y:35})
  controller.begin(drag())
  controller.update({x:1,y:1})
  editor.seek(2)
  controller.commit()
  assert.deepEqual(view(editor), {x:5,y:80})
  editor.seek(1)
  controller.begin(editor.edit(add => {
    add(whole,item,() => ({x:1,y:1}))
    add(part,item,(v,fail) => {
      if (fail) throw Error('Rejected X')
      return v+1
    })
  }))
  controller.update(false)
  assert.throws(() => controller.update(true), /Rejected X/)
  assert.deepEqual(view(editor),{x:0,y:35})
  assert.equal(history.canUndo,false)
  assert.deepEqual([...editor.tracks],[motion,horizontal])
})

test('duplicate writes must agree on type and value', () => {
  const { editor, history, controller, part } = dragFixture([])
  const wrong = new PropertyChannel('x',new ValueType('other'),p=>p.x)
  assert.throws(() => editor.edit(add => {
    add(part,item,() => 3)
    add(wrong.address(whole),item,() => 3)
  }), /type mismatch/)
  controller.begin(editor.edit(add => {
    add(part,item,() => 3)
    add(part,item,() => 4)
  }))
  assert.throws(() => controller.update(null), /Conflicting/)
  assert.equal(history.canUndo,false)
  controller.begin(editor.edit(add => {
    add(part,item,() => 3)
    add(part,item,() => 3)
  }))
  controller.update(null)
  controller.commit()
  assert.equal([...editor.tracks].length,1)
  history.undo()
  assert.equal(history.canUndo,false)
})
