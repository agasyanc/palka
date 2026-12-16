import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Curve, EvaluationContext, Expression, Interpolator, PropertyAddress, PropertyChannel, Track } from 'palka/animation'
import { Point } from 'palka/geometry'
import { Motion, velocityAt } from 'palka/motion'
import { Property, ValueType } from 'palka/properties'

const item = {position:new Point(5,6)}
const address = new PropertyAddress('item', new Property('position',new ValueType('point'),o=>o.position))
const options = {step:.001}
const line = new Interpolator((a,b,p)=>a.add(b.subtract(a).multiply(p)))
const corner = new Track(address,[
  {time:0,value:new Point()}, {time:1,value:new Point(10,0)}, {time:3,value:new Point(10,40)}
],line)
function near(v,x,y,tolerance=1e-8) {
  assert.ok(v && v.distance(new Point(x,y)) < tolerance, JSON.stringify(v)+' vs '+[x,y])
}

test('track boundaries, clamped values and exact corners select one interval',()=>{
  near(velocityAt(corner,-1,options),0,0)
  near(velocityAt(corner,0,options),10,0)
  near(velocityAt(corner,.99999,options),10,0)
  near(velocityAt(corner,1,options),0,20)
  near(velocityAt(corner,1,{...options,side:'incoming'}),10,0)
  near(velocityAt(corner,1,{...options,side:'outgoing'}),0,20)
  near(velocityAt(corner,1,{...options,end:1}),10,0)
  near(velocityAt(corner,1.00001,options),0,20)
  near(velocityAt(corner,3,options),0,20)
  near(velocityAt(corner,4,options),0,0)
  assert.equal(velocityAt(corner,0,{...options,side:'incoming'}),null)
  assert.equal(velocityAt(corner,3,{...options,side:'outgoing'}),null)
  near(velocityAt(new Track(address,[corner.keys[0]]),0,options),0,0)
})

test('Hold jumps never produce a spurious spike or hide the next slope',()=>{
  const hold = new Track(address,[{...corner.keys[0],interpolator:Interpolator.step()},...corner.keys.slice(1)],line)
  for (const t of [0,.5,.999,.999999]) near(velocityAt(hold,t,options),0,0)
  near(velocityAt(hold,1,{...options,side:'incoming'}),0,0)
  near(velocityAt(hold,1,options),0,20)
  near(velocityAt(new Track(address,corner.keys),3,options),0,0)
  near(velocityAt(t=>hold.sample(t),1,{...options,start:0,end:1}),0,0)
  near(velocityAt(t=>hold.sample(t),1,{...options,start:1,end:3}),0,20)
})

test('bounded differences use only interior samples, even on a short interval and a reused point',()=>{
  const scratch = new Point()
  let reads = 0
  const sample = t=>{
    assert.ok(t>2 && t<2.01)
    reads++
    scratch.x = t*t
    scratch.y = -4*t
    return scratch
  }
  const bounds = {step:1,start:2,end:2.01}
  for (const t of [2,2.001,2.009,2.01]) near(velocityAt(sample,t,bounds),2*t,-4)
  assert.equal(reads,12)
  near(velocityAt(sample,2.005,{...bounds,step:.001}),4.01,-4)
  assert.equal(reads,14)
  assert.equal(velocityAt(sample,3,bounds),null)
  assert.equal(velocityAt(sample,2,{...bounds,end:2}),null)
  assert.equal(velocityAt(sample,2,{...bounds,side:'incoming'}),null)
  assert.equal(reads,14)
})

test('composition includes channel overrides, expressions and the custom source environment',()=>{
  const x = new PropertyChannel('x',ValueType.number,p=>p.x)
  const y = new PropertyChannel('y',ValueType.number,p=>p.y)
  const source = {address,sample:(t,frame)=>new Point(-t,t*t*frame.environment.gain)}
  const horizontal = new Track(x.address(address),[{time:0,value:1},{time:2,value:9}])
  const expression = new Expression(y.address(address),(base,ctx)=>base+3*ctx.time)
  const frame = new EvaluationContext(1,[source,horizontal],{environment:{gain:5},expressions:[expression]})
  const read = t=>frame.at(t).compose(address,item,(_,get)=>new Point(get(x),get(y)))
  const original = frame.read(address,item)
  for (const t of [1,2,0,.25,1]) {
    near(velocityAt(read,t,{...options,start:0,end:2}),4,10*t+3)
  }
  assert.equal(frame.read(address,item),original)
  assert.deepEqual(item.position,new Point(5,6))
})

test('velocity agrees with analytic eased motion, overshoot, and independently split segments',()=>{
  const a = new Point(), b = new Point(100,0)
  const path = Motion.cubic(new Point(0,100),new Point(0,100))
  for (const curve of [Curve.linear,Curve.easeInOut,Curve.bezier(.25,1.5,.75,1.5)]) {
    const track = new Track(address,[{time:0,value:a,curve},{time:2,value:b}],path)
    const split = track.insertKey(.75)
    for (const t of [0,.1,.75,1,1.9,2]) {
      const expected = path.derivative(a,b,curve.evaluate(t/2)).multiply(curve.derivative(t/2)/2)
      for (const source of [track,split]) {
        for (const method of ['auto','analytic','numeric']) {
          near(velocityAt(source,t,{step:.0001,method}),expected.x,expected.y,.001)
        }
      }
    }
  }
})

test('a plain coordinate sampler supports subframe times and independent one-sided limits',()=>{
  const read = t=>({x:t<0 ? 2*t : 100+3*t, y:t*t})
  near(velocityAt(read,0,{step:.1,side:'incoming'}),2,0)
  near(velocityAt(read,0,{step:.1,side:'outgoing'}),3,0)
  near(velocityAt(read,.5,options),3,1)
})

test('invalid sampling parameters and nonfinite positions cannot leak invalid velocity',()=>{
  for (const step of [0,-1,NaN,Infinity]) assert.throws(()=>velocityAt(corner,1,{step}),RangeError)
  for (const extra of [{side:'both'},{start:NaN},{end:Infinity},{start:2,end:1}]) {
    assert.throws(()=>velocityAt(corner,1,{...options,...extra}),RangeError)
  }
  assert.throws(()=>velocityAt(corner,Infinity,options),RangeError)
  assert.throws(()=>velocityAt(()=>new Point(NaN,1),1,options),RangeError)
  assert.equal(velocityAt(assert.fail,1e16,options),null)
  assert.equal(velocityAt(assert.fail,1e16,{...options,side:'outgoing'}),null)
})

const analytic = {step:.001,method:'analytic'}
const numeric = {step:.001,method:'numeric'}

test('legacy positional interpolators and custom track shapes still use numerical sampling',()=>{
  const legacy = new Interpolator(line.mix,()=>[line,line])
  const track = new Track(address,corner.keys,legacy)
  assert.equal(legacy.derivative,undefined)
  assert.equal(track.insertKey(.5).keys[0].interpolator,line)
  const external = {keys:corner.keys,sample:t=>corner.sample(t)}
  for (const source of [track,external,t=>track.sample(t)]) {
    near(velocityAt(source,.25,options),10,0)
    near(velocityAt(source,.25,numeric),10,0)
    assert.equal(velocityAt(source,.25,analytic),null)
  }
  assert.equal(velocityAt(assert.fail,.25,analytic),null)
  assert.throws(()=>velocityAt(track,1,{step:.01,method:'other'}),RangeError)
})

test('mode dispatch honors key overrides and does not probe the other implementation',()=>{
  let reads = 0, derivatives = 0
  const linear = new Interpolator({
    mix(a,b,t) { reads++; return line.mix(a,b,t) },
    derivative(a,b) { derivatives++; return b.subtract(a) }
  })
  const track = new Track(address,[corner.keys[0],{...corner.keys[1],interpolator:line},corner.keys[2]],linear)
  near(velocityAt(track,0,options),10,0)
  near(velocityAt(track,1,{...analytic,side:'incoming'}),10,0)
  assert.equal(velocityAt(track,1,analytic),null)
  assert.equal(reads,0)
  near(velocityAt(track,1,options),0,20)
  near(velocityAt(track,.5,numeric),10,0)
  assert.equal(reads,2)
  assert.equal(derivatives,2)
  const hold = new Track(address,[{...corner.keys[0],curve:assert.fail},corner.keys[1]])
  for (const method of [options,analytic,numeric]) near(velocityAt(hold,1,method),0,0)
})

test('analytic progress rate includes custom easing, duration and the retained domain after splitting',()=>{
  const rule = new Interpolator({
    mix:(a,b,p)=>line.mix(a,b,p*p),
    derivative:(a,b,p)=>b.subtract(a).multiply(2*p),
    split:()=>null
  })
  const build = curve=>new Track(address,[
    {time:2,value:new Point(),curve},{time:6,value:new Point(8,16)}
  ],rule)
  const custom = new Curve(t=>t*t,t=>2*t)
  const original = build(custom)
  const split = original.insertKey(3).insertKey(5)
  assert.equal(split.keys[1].domain.end,6)
  for (const t of [2,3,4,5,6]) {
    const p = (t-2)/4
    for (const source of [original,split]) {
      near(velocityAt(source,t,analytic),8*p**3,16*p**3)
      near(velocityAt(source,t,options),8*p**3,16*p**3)
    }
  }
  const opaque = build(t=>t*t)
  assert.equal(velocityAt(opaque,4,analytic),null)
  assert.deepEqual(velocityAt(opaque,4,options),velocityAt(opaque,4,numeric))
})

test('analytic singularities remain null while numeric explicitly estimates across a reversal',()=>{
  const a = new Point(), b = new Point(100,0)
  const path = Motion.cubic(b,b)
  const reversal = new Track(address,[{time:0,value:a},{time:1,value:a}],path)
  const vertical = new Track(address,[{time:0,value:a,curve:Curve.bezier(0,1,.5,1)},{time:1,value:b}],path)
  for (const method of [options,analytic]) {
    assert.equal(velocityAt(reversal,.5,method),null)
    assert.equal(velocityAt(vertical,0,method),null)
  }
  near(velocityAt(reversal,.5,numeric),0,0)
  assert.ok(velocityAt(vertical,0,numeric).length()>100)
  const invalid = new Track(address,corner.keys,new Interpolator({mix:line.mix,derivative:()=>new Point(NaN,1)}))
  assert.throws(()=>velocityAt(invalid,.25,options),RangeError)
})

test('numeric defaults expose their derivative through both standalone bundles',()=>{
  const scalar = new PropertyAddress('n',new Property('x',ValueType.number,o=>o.x))
  const track = new Track(scalar,[{time:0,value:1},{time:1,value:8}])
  for (const rule of [track.interpolator,Interpolator.linear,new Interpolator(ValueType.number.mix)]) {
    assert.equal(rule.derivative(1,8,.4),7)
    assert.ok(Object.isFrozen(rule))
  }
  assert.equal(Interpolator.step().derivative,undefined)
})
