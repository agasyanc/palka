import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Point } from 'palka/geometry'
import { ArcLengthTable, cubicArcLength, cubicPoint, cubicTangent } from 'palka/bezier'
import { CubicMotion, Motion } from 'palka/motion'
import { Curve, EvaluationContext, Expression, Interpolator, PropertyAddress, PropertyChannel, Track } from 'palka/animation'
import { Property, ValueType } from 'palka/properties'
import { History } from 'palka/history'
import { KeyframeEditor } from 'palka/keyframes'

const point = new ValueType('point', (a,b) => a.equals(b))
const position = new PropertyAddress('card', new Property('position', point, item => item.position))
const card = {position: new Point(4,5)}
const start = new Point(), end = new Point(480,0)
const outgoing = new Point(50,400), incoming = new Point(-220,-250)
const motion = Motion.cubic(outgoing, incoming)
const segment = motion.segment(start, end)
const table = motion.table(start, end)
const track = (rule = motion, curve) => new Track(position, [
  {time:0,value:start,curve,interpolator:rule}, {time:2,value:end}
])
function near(a, b, tolerance = 1e-8) {
  assert.ok(Math.abs(a-b) <= tolerance, a + ' vs ' + b)
}

test('relative handles, reusable distance tables and explicit parameter sampling', () => {
  assert.ok(motion instanceof CubicMotion)
  assert.deepEqual(segment.p1, new Point(50,400))
  assert.deepEqual(segment.p2, new Point(260,-250))
  const raw = Motion.cubic(outgoing, incoming, {parameterization:'parameter'})
  const distanceTrack = track()
  assert.deepEqual(track(raw).sample(1), cubicPoint(segment,.5))
  assert.ok(distanceTrack.sample(1).distance(track(raw).sample(1)) > 1)
  near(table.length, cubicArcLength(segment,0,1,8192), 1e-5)
  assert.deepEqual(distanceTrack.sample(1), table.pointAt(table.length/2))
  assert.equal(motion.table(start,end),table)
  assert.equal(table.parameterAt(-1),0)
  assert.equal(table.parameterAt(table.length+1),1)
  assert.deepEqual(table.pointAt(-1),start)
  assert.deepEqual(table.pointAt(table.length+1),end)
})

test('equal time steps cover equal arc lengths, including a loop and a reversal', () => {
  for (const curve of [
    segment,
    {p0:start, p1:new Point(100,100), p2:new Point(100,-100), p3:start},
    {p0:start, p1:new Point(200,0), p2:new Point(-200,0), p3:start},
    {p0:start, p1:start, p2:start, p3:end}
  ]) {
    const lookup = new ArcLengthTable(curve)
    const step = lookup.length / 100
    let previous = 0
    for (let i=1; i<=100; i++) {
      const t = lookup.parameterAt(i*step)
      assert.ok(t > previous)
      // Independent, dense integration. Chords would cut across the bends.
      near(cubicArcLength(curve,previous,t,1024)/step, 1, 1e-5)
      previous = t
    }
  }
})

test('a collinear cubic can have nonlinear speed and zero endpoint derivatives', () => {
  const line = new ArcLengthTable({p0:start,p1:start,p2:start,p3:end})
  near(line.length,480)
  near(line.parameterAt(60),.5)
  near(line.pointAt(240).x,240)
  const still = new ArcLengthTable({p0:end,p1:end,p2:end,p3:end})
  assert.equal(still.length,0)
  assert.equal(still.parameterAt(12),0)
  assert.deepEqual(still.pointAt(0),end)
  const straight = Motion.cubic(start,start)
  assert.deepEqual(straight.mix(start,end,-.25), new Point(-120,0))
  assert.deepEqual(straight.mix(start,end,1.25), new Point(600,0))
  assert.deepEqual(straight.mix(end,end,1.25), end)
})

test('table snapshots do not change with inputs, cached endpoints are checked before reuse', () => {
  const a = start.copy(), b = end.copy(), handle = outgoing.copy()
  const path = Motion.cubic(handle, incoming)
  const saved = path.table(a,b)
  handle.x = 100
  assert.deepEqual(path.outgoing, outgoing)
  a.x = 32
  assert.notEqual(path.table(a,b), saved)
  assert.deepEqual(saved.pointAt(0),start)
  b.y = 42
  assert.deepEqual(path.mix(a,b,1),b)
  assert.equal(path.table(start,end), path.table(start,end))
  assert.throws(() => { saved.curve.p0.x = 100 }, TypeError)
  assert.throws(() => table.pointAt(NaN), RangeError)
  assert.throws(() => new ArcLengthTable({...segment,p2:new Point(Infinity,0)}), RangeError)
  assert.throws(() => Motion.cubic(start,end,{parameterization:'bad'}), RangeError)
  assert.throws(() => Motion.cubic(start,new Point(NaN,1)), RangeError)
  assert.throws(() => motion.mix(start,end,Infinity), RangeError)
})

test('easing maps time to distance before channel composition and expressions', () => {
  const x = new PropertyChannel('x',ValueType.number, p => p.x)
  const y = new PropertyChannel('y',ValueType.number, p => p.y)
  const horizontal = new Track(x.address(position), [{time:0,value:0,curve:t=>t*t},{time:2,value:40}])
  const frame = new EvaluationContext(1,[track(motion,Curve.easeIn),horizontal], {
    expressions:[new Expression(y.address(position), value => value + 1)]
  })
  const expected = table.pointAt(Curve.easeIn.evaluate(.5)*table.length)
  assert.deepEqual(frame.read(position,card),expected)
  const result = frame.compose(position,card,(_, read) => new Point(read(x), read(y)))
  assert.deepEqual(result, new Point(10, expected.y+1))
  assert.deepEqual(card.position, new Point(4,5))
  assert.equal(track(Interpolator.step(),Curve.easeIn).sample(1),start)
  near(track(motion, Curve.bezier(.25,1.5,.75,1.5)).sample(1).distance(end),table.length*.25)
})

test('insertion preserves position and timing across the whole interval in either mode', () => {
  for (const path of [motion, Motion.cubic(outgoing,incoming,{parameterization:'parameter'})]) {
    for (const easing of [undefined, Curve.easeInOut, Curve.bezier(.25,1.5,.75,1.5), t => t*t]) {
      const initial = track(path,easing)
      const split = initial.insertKey(.37).insertKey(1.25).insertKey(.9)
      assert.equal(split.keys.length,5)
      const local = !easing || easing === Curve.easeInOut
      for (const key of split.keys.slice(0,-1)) {
        assert.equal(!!key.domain,!local)
        if (local) assert.notEqual(key.interpolator,path)
      }
      const parameter = path.parameterization === 'parameter'
      const velocity = (source,t) => source.sample(t+.0001).subtract(source.sample(t-.0001)).multiply(5000)
      for (let i=0; i<=1000; i++) {
        const t = i/500 // includes all three joins
        if (!local) assert.deepEqual(split.sample(t),initial.sample(t))
        else {
          near(split.sample(t).distance(initial.sample(t)),0,parameter ? 1e-10 : 2e-5)
          near(velocity(split,t).distance(velocity(initial,t)),0,parameter ? 1e-8 : .005)
        }
      }
    }
  }
})

test('KeyframeEditor inserts raw positions and restores the original path with one undo', () => {
  const history = new History()
  const initial = track(motion,Curve.easeOut)
  const editor = new KeyframeEditor(history,[initial])
  editor.seek(.75)
  const saved = editor.frame()
  assert.equal(editor.insertKey(position),true)
  const split = editor.track(position)
  assert.deepEqual(split.keys[1].value,initial.sample(.75))
  assert.equal(editor.insertKey(position),false)
  const gesture = editor.edit(add => add(position,card,(p,delta)=>p.add(delta)))
  gesture.begin()
  gesture.update(new Point(20,30))
  assert.deepEqual(editor.read(position,card),initial.sample(.75).add(new Point(20,30)))
  assert.ok(editor.frame().at(.5).read(position,card).distance(initial.sample(.5))>0)
  gesture.cancel()
  near(editor.frame().at(.5).read(position,card).distance(initial.sample(.5)),0,2e-5)
  history.undo()
  assert.equal(editor.track(position),initial)
  assert.equal(history.canUndo,false)
  history.redo()
  assert.equal(editor.track(position),split)
  assert.deepEqual(saved.read(position,card),editor.read(position,card))
})

test('split uses arc length or raw parameter and supports loops and stationary paths', () => {
  for (const mode of ['distance','parameter']) {
    for (const [path, to] of [
      [Motion.cubic(outgoing,incoming,{parameterization:mode}),end],
      [Motion.cubic(outgoing,incoming,{parameterization:mode}),start],
      [Motion.cubic(start,start,{parameterization:mode}),start]
    ]) {
      const [left,right] = path.split(start,to,.3)
      const join = path.mix(start,to,.3)
      const u = mode === 'distance' && path.table(start,to).length
        ? path.table(start,to).parameterAt(.3*path.table(start,to).length) : .3
      assert.equal(left.parameterization,mode)
      assert.equal(right.parameterization,mode)
      for (let i=0; i<=100; i++) {
        const t = i/100
        const original = path.segment(start,to)
        near(cubicPoint(left.segment(start,join),t).distance(cubicPoint(original,t*u)),0)
        near(cubicPoint(right.segment(join,to),t).distance(cubicPoint(original,u+(1-u)*t)),0)
      }
    }
  }
  for (const t of [-1,0,1,2]) assert.equal(motion.split(start,end,t),null)
  assert.throws(()=>motion.split(start,end,NaN),RangeError)
})

test('custom rules receive eased progress and may decline subdivision', () => {
  const mix = (a,b,t) => a.add(b.subtract(a).multiply(t))
  const left = new Interpolator(mix), right = new Interpolator(mix)
  const rule = new Interpolator(mix,(a,b,p) => {
    assert.equal(a,start)
    assert.equal(b,end)
    near(p,Curve.easeIn.evaluate(.25))
    return [left,right]
  })
  const original = new Track(position, [{time:0,value:start,curve:Curve.easeIn},{time:2,value:end}],rule)
  const split = original.insertKey(.5)
  assert.equal(split.keys[0].interpolator,left)
  assert.equal(split.keys[1].interpolator,right)
  for (const t of [.1,.5,1.3]) near(original.sample(t).distance(split.sample(t)),0)
  const decline = new Interpolator(mix,()=>null)
  const restricted = track(decline).insertKey(.5)
  assert.deepEqual(restricted.keys[0].domain,{start:0,end:2,from:start,to:end})
  assert.deepEqual(restricted.keys[1].domain,restricted.keys[0].domain)
})

test('editing either handle at an inserted key leaves the opposite interval intact through undo and redo', () => {
  const history = new History()
  const original = track(motion,Curve.easeInOut)
  const editor = new KeyframeEditor(history,[original])
  editor.seek(.75)
  editor.insertKey(position)
  const split = editor.track(position)
  const [a,b] = split.keys
  const left = a.interpolator, right = b.interpolator
  const editedLeft = Motion.cubic(left.outgoing,new Point(-10,80),left)
  const editedRight = Motion.cubic(new Point(120,50),right.incoming,right)
  for (const time of [-1,.6,2]) assert.equal(split.withInterpolator(time,editedLeft),split)
  assert.equal(editor.setInterpolator(position,0,left),false)
  assert.equal(editor.setInterpolator(position,0,editedLeft),true)
  const first = editor.track(position)
  assert.equal(first.keys[0].curve,a.curve)
  assert.equal(first.keys[1].interpolator,right)
  assert.ok(first.sample(.4).distance(split.sample(.4))>1)
  assert.equal(editor.setInterpolator(position,.75,editedRight),true)
  const both = editor.track(position)
  assert.equal(both.keys[1].curve,b.curve)
  assert.ok(both.sample(1.3).distance(first.sample(1.3))>1)
  for (let i=0; i<=200; i++) {
    const t = i/100
    if (t>=.75) assert.deepEqual(first.sample(t),split.sample(t))
    if (t<=.75) assert.deepEqual(both.sample(t),first.sample(t))
  }
  history.undo()
  assert.equal(editor.track(position),first)
  history.undo()
  assert.equal(editor.track(position),split)
  history.redo()
  history.redo()
  assert.equal(editor.track(position),both)
})

test('forward tangents handle collapsed endpoints, stationary inflections and reversals', () => {
  const a = new Point(2,3), b = new Point(5,7)
  const direction = new Point(.6,.8)
  for (const [p1,p2] of [[a,b],[a,a],[b,b]]) {
    const line = {p0:a,p1,p2,p3:b}
    for (const t of [0,.5,1]) near(cubicTangent(line,t).distance(direction),0)
  }
  assert.deepEqual(cubicTangent({p0:a,p1:b,p2:a,p3:b},.5),direction)
  assert.equal(cubicTangent({p0:a,p1:b,p2:b,p3:a},.5),null)
  assert.equal(cubicTangent({p0:a,p1:a,p2:a,p3:a},.25),null)
  assert.throws(()=>cubicTangent(segment,NaN),RangeError)
})

test('roundoff at a reversal cannot invent a heading on large or tiny paths', () => {
  for (const scale of [1e-18,1,1e15]) {
    const curve = {p0:start,p1:new Point(-.3*scale,0),p2:new Point(-.1*scale,0),p3:new Point(.6*scale,0)}
    assert.equal(cubicTangent(curve,.3),null)
    assert.equal(cubicTangent(curve,.3-1e-8).x,-1)
    assert.equal(cubicTangent(curve,.3+1e-8).x,1)
  }
})

test('distance and parameter derivatives distinguish stops from undefined directions', () => {
  const line = Motion.cubic(start,start)
  const raw = Motion.cubic(start,start,{parameterization:'parameter'})
  for (const p of [0,.5,1]) {
    assert.equal(line.tangent(start,start,p),null)
    assert.deepEqual(line.derivative(start,start,p),Point.zero())
    assert.deepEqual(line.derivative(start,end,p),end)
    assert.deepEqual(raw.tangent(start,end,p),new Point(1,0))
  }
  assert.deepEqual(raw.derivative(start,end,0),Point.zero())
  assert.deepEqual(raw.derivative(start,end,1),Point.zero())
  const back = Motion.cubic(end,end)
  assert.equal(back.tangent(start,start,.5),null)
  assert.equal(back.derivative(start,start,.5),null)
  assert.deepEqual(Motion.cubic(end,end,{parameterization:'parameter'}).derivative(start,start,.5),Point.zero())
  assert.throws(()=>line.tangent(start,end,Infinity),RangeError)
  assert.throws(()=>raw.derivative(start,end,NaN),RangeError)
})

test('path direction follows increasing progress, including extrapolation on both ends', () => {
  for (const path of [motion,Motion.cubic(outgoing,incoming,{parameterization:'parameter'})]) {
    for (const p of [-.25,.25,.5,.75,1.25]) {
      const h = 1e-5
      const numeric = path.mix(start,end,p+h).subtract(path.mix(start,end,p-h)).divide(2*h)
      const delta = path.derivative(start,end,p)
      near(path.tangent(start,end,p).distance(delta.normalize()),0)
      near(numeric.distance(delta),0,path===motion ? .01 : 1e-5)
      if (path===motion) near(delta.length(),table.length)
    }
  }
  assert.deepEqual(motion.tangent(start,end,-1),motion.tangent(start,end,0))
  assert.deepEqual(motion.tangent(start,end,2),motion.tangent(start,end,1))
  const ease = Curve.bezier(.25,1.5,.75,1.5)
  const progress = ease.evaluate(.9)
  assert.ok(progress>1)
  const velocity = motion.derivative(start,end,progress).multiply(ease.derivative(.9))
  assert.ok(velocity.dot(motion.tangent(start,end,progress))<0)
})

test('chain rule preserves velocity across a split, including both sides at the join', () => {
  const curve = Curve.easeInOut, cut = .37, duration = 2
  const [before,after] = curve.split(cut)
  const velocity = (path,a,b,ease,t,span) =>
    path.derivative(a,b,ease.evaluate(t)).multiply(ease.derivative(t)/span)
  for (const path of [motion,Motion.cubic(outgoing,incoming,{parameterization:'parameter'})]) {
    const progress = curve.evaluate(cut)
    const mid = path.mix(start,end,progress)
    const [left,right] = path.split(start,end,progress)
    const tolerance = path===motion ? 5e-5 : 1e-9
    for (let i=0; i<=1000; i++) {
      const t = i/1000
      const expected = velocity(path,start,end,curve,t,duration)
      if (t<=cut) near(velocity(left,start,mid,before,t/cut,cut*duration).distance(expected),0,tolerance)
      if (t>=cut) near(velocity(right,mid,end,after,(t-cut)/(1-cut),(1-cut)*duration).distance(expected),0,tolerance)
    }
    near(left.tangent(start,mid,1).distance(right.tangent(mid,end,0)),0)
  }
})
