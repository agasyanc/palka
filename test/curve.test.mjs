import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Property, ValueType } from 'palka/properties'
import { Curve, EvaluationContext, Expression, Interpolator, PropertyAddress, PropertyChannel, Track } from 'palka/animation'
import { numberConstraint } from 'palka/number'
import { KeyframeEditor } from 'palka/keyframes'
import { History } from 'palka/history'

const item = Object.freeze({ opacity: .25 })
const opacity = new Property('opacity', ValueType.number, p => p.opacity,
  { normalize: numberConstraint({min:0,max:1}) })
const address = new PropertyAddress('item', opacity)
const make = curve => new Track(address, [{time:2,value:0,curve}, {time:6,value:1}])
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-9, a + ' vs ' + b)

test('linear, presets and functions map local time with exact endpoints', () => {
  for (const curve of [Curve.linear, Curve.ease, Curve.easeIn, Curve.easeOut, Curve.easeInOut, new Curve(t => t*t)]) {
    assert.equal(curve.evaluate(-1), 0)
    assert.equal(curve.evaluate(1), 1)
    assert.equal(curve.evaluate(2), 1)
    assert.equal(make(curve).sample(3), curve.evaluate(.25))
  }
  assert.equal(Curve.linear.evaluate(.125), .125)
  near(Curve.ease.evaluate(.5), .80240338758)
  near(Curve.easeIn.evaluate(.5), .31535681257)
  near(Curve.easeOut.evaluate(.5), .68464318743)
  near(Curve.easeInOut.evaluate(.5), .5)
  assert.equal(make(t => t*t).sample(3), .0625)
  assert.deepEqual(Curve.easeInOut.controls, [.42,0,.58,1])
  assert.ok(Object.isFrozen(Curve.easeInOut.controls))
})

test('inverts Bézier time even for flat endpoints and a stationary midpoint', () => {
  const component = (u,p,q) => 3*(1-u)**2*u*p + 3*(1-u)*u*u*q + u**3
  for (const [a,b] of [[0,0],[1,1],[1,0],[.9,.05],[0,1],[.3,.7]]) {
    const curve = Curve.bezier(a,-.5,b,1.5)
    for (let i=0; i<=100; i++) {
      const u = i/100
      near(curve.evaluate(component(u,a,b)), component(u,-.5,1.5))
    }
  }
  const time = 1 - Number.EPSILON
  near(Curve.bezier(1,1/3,1,2/3).evaluate(time), 1-Math.cbrt(1-time))
  near(Curve.bezier(0,1/3,0,2/3).evaluate(1e-15), 1e-5)
})

test('rejects invalid controls, times and nonfinite function results', () => {
  for (const args of [[-1,0,.5,1],[0,0,1.1,1],[0,NaN,1,1],[0,0,0,Infinity]]) {
    assert.throws(() => Curve.bezier(...args), RangeError)
  }
  assert.throws(() => Curve.linear.evaluate(NaN), RangeError)
  assert.throws(() => make(() => Infinity).sample(4), RangeError)
})

test('exact keys and both explicit and implicit Hold bypass the outgoing curve', () => {
  const fail = () => assert.fail('inactive curve')
  const track = new Track(address, [
    { time:0,value:1,curve:fail,interpolator:Interpolator.step() },
    { time:1,value:0,curve:t => t*t },
    { time:2,value:1,curve:fail }
  ])
  assert.deepEqual([-.1,0,.99,1,1.5,2,3].map(t => track.sample(t)), [1,1,1,0,.25,1,1])
  const text = new PropertyAddress('item', new Property('label',ValueType.string,p => p.label))
  const labels = new Track(text, [{time:0,value:'a',curve:fail},{time:1,value:'b'}])
  assert.equal(labels.sample(.5),'a')
  assert.equal(labels.sample(1),'b')
})

test('overshoot reaches the mixer and expression before property constraints', () => {
  const track = make(Curve.bezier(.25,1.5,.75,1.5))
  assert.equal(track.sample(4),1.25)
  assert.equal(make(Curve.bezier(.25,-.5,.75,-.5)).sample(4),-.25)
  assert.equal(make(t => t * 3).sample(4),1.5)
  assert.equal(new EvaluationContext(4,[track]).read(address,item),1)
  const frame = new EvaluationContext(4,[track],{expressions:[new Expression(address,v => v/2)]})
  assert.equal(frame.base(address,item),1.25)
  assert.equal(frame.read(address,item),.625)
})

test('a channel applies easing before its custom value mixer', () => {
  const x = new PropertyChannel('x',ValueType.number,p => p.x)
  const pos = new PropertyAddress('node',new Property('position',new ValueType('point'),p => p.position))
  const track = new Track(x.address(pos), [{time:0,value:0,curve:t => t*t},{time:1,value:16}],
    new Interpolator((a,b,t) => a+(b-a)*t*t))
  const frame = new EvaluationContext(.5,[track])
  assert.deepEqual(frame.compose(pos,{position:{x:7,y:8}},(p,read) => ({...p,x:read(x)})),{x:1,y:8})
})

test('key editing keeps the outgoing curve across preview, cancel, commit and history', () => {
  const track = make(t => t*t)
  const history = new History()
  const editor = new KeyframeEditor(history,[track])
  editor.seek(4)
  const edit = () => {
    const gesture = editor.edit(add => add(address,item,(v,d) => v+d))
    gesture.begin()
    gesture.update(.25)
    return gesture
  }
  const first = edit()
  const sample = t => editor.frame().at(t).base(address,item)
  assert.equal(sample(5),.625)
  first.cancel()
  assert.equal(sample(5),.5625)
  edit().commit()
  assert.equal(sample(3),.125)
  assert.equal(sample(5),.625)
  assert.equal(editor.track(address).keys[1].curve,track.keys[0].curve)
  assert.equal(track.withKey(2,.1).keys[0].curve,track.keys[0].curve)
  history.undo()
  assert.equal(editor.track(address),track)
  history.redo()
  assert.equal(sample(5),.625)
})

function unchanged(before, after) {
  for (let i = 0; i <= 1000; i++) {
    const time = 2 + i / 250
    near(after.sample(time), before.sample(time))
  }
}

test('insertKey preserves linear and Bézier motion across repeated splits, including overshoot', () => {
  for (const curve of [undefined, Curve.linear, Curve.ease, Curve.easeInOut,
    Curve.bezier(.25,1.5,.75,1.5), Curve.bezier(0,.3,0,.8), Curve.bezier(1,0,0,1)]) {
    const track = make(curve)
    const first = track.insertKey(3.2)
    assert.equal(first.keys[1].value, track.sample(3.2))
    if (curve === Curve.ease) {
      assert.notDeepEqual(first.keys[0].curve.controls, curve.controls)
      assert.ok(first.keys[1].curve.controls)
    }
    const split = first.insertKey(4).insertKey(5.96).insertKey(2.1)
    unchanged(track, split)
    assert.equal(split.keys.length, 6)
    assert.equal(track.keys.length, 2)
    assert.equal(split.insertKey(4), split)
  }
  assert.throws(() => make().insertKey(NaN), RangeError)
  assert.throws(() => Curve.ease.split(1), RangeError)
})

test('equal endpoints still preserve excursions and arbitrary functions at their original time', () => {
  // At the midpoint the Bézier returns to the starting value.
  for (const curve of [Curve.bezier(.25,-1,.75,2/3), t => 4*t*(1-t), t => t < .3 ? 0 : .8]) {
    const track = make(curve)
    const split = track.insertKey(4).insertKey(3.2).insertKey(5)
    unchanged(track, split)
    unchanged(track, new Track(address, split.keys))
    assert.equal(split.withKey(4,.25).sample(4),.25)
    assert.notEqual(split.withKey(4,.25).sample(4.5),split.sample(4.5))
  }
  assert.equal(make(t => 4*t*(1-t)).insertKey(4).sample(5), .75)
})

test('custom nonlinear mixer, explicit Hold and discrete values retain their interval rules', () => {
  const mixer = new Interpolator((a,b,t) => a+(b-a)*t*t)
  const track = new Track(address, [
    {time:2,value:0,curve:Curve.easeOut,interpolator:mixer},
    {time:6,value:1}
  ])
  unchanged(track, track.insertKey(4).insertKey(5).insertKey(2.5))
  const held = new Track(address, [
    {time:2,value:0,curve:assert.fail,interpolator:Interpolator.step()},
    {time:6,value:1}
  ])
  unchanged(held, held.insertKey(4))
  const label = new PropertyAddress('item', new Property('label',ValueType.string,p => p.label))
  const words = new Track(label,[{time:2,value:'a'},{time:6,value:'b'}]).insertKey(4)
  assert.deepEqual([2,4,5,6].map(t=>words.sample(t)), ['a','a','a','b'])
})

test('outside the keyed range insertion keeps clamped values even with a nonconstant mixer', () => {
  const track = new Track(address, [{time:4,value:7}], new Interpolator(() => 42))
  const more = track.insertKey(2).insertKey(6)
  unchanged(track, more)
  assert.equal(more.sample(-100),7)
  assert.equal(more.sample(100),7)
})

test('playhead insertion records a raw key, skips busy or missing tracks and supports undo and redo', () => {
  const track = make(Curve.bezier(.25,1.5,.75,1.5))
  const history = new History()
  const editor = new KeyframeEditor(history,[track])
  const changes = []
  editor.watch('change', () => changes.push(editor.track(address).keys.length))
  const options = {expressions:[new Expression(address, v => v/2)]}
  editor.seek(4)
  const before = editor.frame(options)
  const edit = editor.edit(add => add(address,item,(v,d) => v+d))
  edit.begin()
  edit.update(.25)
  assert.equal(editor.insertKey(address),false)
  assert.equal(editor.read(address,item),1.5)
  edit.cancel()
  assert.equal(editor.insertKey(new PropertyAddress('other',opacity)),false)
  assert.equal(history.canUndo,false)
  assert.equal(editor.insertKey(address),true)
  const inserted = editor.track(address)
  assert.equal(inserted.keys[1].value,1.25)
  assert.equal(editor.frame(options).read(address,item),.625)
  assert.equal(editor.insertKey(address),false)
  unchanged(track,inserted)
  history.undo()
  assert.equal(history.canUndo,false)
  assert.equal(editor.track(address),track)
  assert.equal(history.redo(),true)
  assert.equal(editor.track(address),inserted)
  assert.deepEqual(changes,[3,2,3])
  assert.equal(before.read(address,item),.625)
  assert.equal(item.opacity,.25)
})

test('original domains survive a document round trip with registered functions', () => {
  const pulse = t => 4*t*(1-t)
  const track = make(pulse)
  const split = track.insertKey(4).insertKey(5)
  const saved = JSON.stringify(split.keys.map(k => ({
    time:k.time, value:k.value, domain:k.domain, curveId:'pulse'
  })))
  const rules = { pulse }
  const keys = JSON.parse(saved).map(k => ({ ...k, curve:rules[k.curveId] }))
  const loaded = new Track(address, keys)
  keys[0].domain.end = 99
  unchanged(track, loaded)
  assert.ok(Object.isFrozen(loaded.keys[0].domain))
  assert.throws(() => new Track(address, [{time:2,value:0,domain:{start:2,end:3,from:0,to:1}},
    {time:4,value:1}]), /domain/)
})

test('easing derivatives match local slopes, including negative progress rates', () => {
  const overshoot = Curve.bezier(.25,1.5,.75,1.5)
  for (const curve of [Curve.linear,Curve.ease,Curve.easeIn,Curve.easeOut,Curve.easeInOut,overshoot]) {
    const h = 1e-6
    for (let i=1; i<100; i++) {
      const t = i/100
      near(curve.derivative(t),(curve.evaluate(t+h)-curve.evaluate(t-h))/(2*h))
    }
    assert.equal(curve.derivative(-.01),0)
    assert.equal(curve.derivative(1.01),0)
  }
  assert.ok(overshoot.derivative(.9)<0)
  assert.equal(Curve.easeInOut.derivative(0),0)
  assert.equal(Curve.easeInOut.derivative(1),0)
  near(Curve.easeIn.derivative(1),1/.58)
  near(Curve.easeOut.derivative(0),1/.58)
  assert.throws(()=>Curve.linear.derivative(Infinity), RangeError)
})

test('vertical timing tangents are distinct from removable stationary points', () => {
  assert.equal(Curve.bezier(0,.1,.7,.9).derivative(0),null)
  assert.equal(Curve.bezier(.1,.2,1,.9).derivative(1),null)
  assert.equal(Curve.bezier(0,0,0,.2).derivative(0),null)
  assert.equal(Curve.bezier(1,0,0,1).derivative(.5),null)
  for (const [x1,x2,t] of [[0,0,0],[1,1,1],[1,0,.5]]) {
    assert.equal(Curve.bezier(x1,x1,x2,x2).derivative(t),1)
  }
})

test('custom derivatives bypass sampling and numerical differences respect both boundaries', () => {
  const explicit = new Curve(()=>assert.fail('unnecessary sample'), t=>2*t)
  const numeric = new Curve(t=>t*t)
  for (const t of [0,.000001,.4,.999999,1]) {
    near(explicit.derivative(t),2*t)
    near(numeric.derivative(t),2*t)
  }
  assert.throws(()=>new Curve(t=>t,()=>NaN).derivative(.4),RangeError)
})
