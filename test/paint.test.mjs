import test from 'node:test'
import assert from 'node:assert/strict'
import { Paint, SolidPaint, GradientStop, LinearGradient, RadialGradient, ConicGradient } from 'palka/paint'
import { Fill, Stroke, Appearance, Style } from 'palka/appearance'
import { Shape } from 'palka/shapes'
import { Color } from 'palka/color'
import { Transaction, History } from 'palka/history'
import { Property, ValueType } from 'palka/properties'
import { EvaluationContext, PropertyAddress, Track } from 'palka/animation'

const start = {x:0,y:0}, end = {x:1,y:0}, center = {x:.5,y:.5}
const stops = [new GradientStop({id:'a',offset:0,color:'#fff'}),
  new GradientStop({id:'b',offset:1,color:'#000'})]
const linear = new LinearGradient({start,end,stops})
const radial = new RadialGradient({center,radius:.5,stops})
const conic = new ConicGradient({center,stops})

test('shorthand and explicit solids compare by RGBA and share frozen colors', () => {
  const input = new Color('#abc')
  const solid = new SolidPaint(input)
  const fill = new Fill({paint:solid})
  input.r = 0
  assert.equal(fill.paint,solid)
  assert.equal(fill.with({paint:'#aabbcc'}),fill)
  assert.equal(fill.with({paint:solid.color}),fill)
  assert.notEqual(fill.with({paint:'#abc0'}),fill)
  assert.equal(new SolidPaint(solid.color).color,solid.color)
  assert.ok(new Stroke({paint:'#fff'}).paint instanceof SolidPaint)
  assert.throws(()=>{solid.color.alpha = 0},TypeError)
  assert.throws(()=>Paint.from({kind:'solid'}),TypeError)
})

test('gradient inputs are detached and immutable, including coordinates and colors', () => {
  const color = new Color('#f00')
  const p = {x:1,y:2}
  const input = [{offset:.1,color},stops[1]]
  const ramp = new LinearGradient({start:p,end,stops:input})
  input.pop()
  p.x = 0
  color.r = 0
  assert.equal(ramp.start.x,1)
  assert.equal(ramp.stops[0].color.r,255)
  assert.equal(ramp.stops[1],stops[1])
  assert.ok(ramp.stops[0].id)
  for (const value of [ramp,ramp.start,ramp.stops,ramp.stops[0],ramp.stops[0].color])
    assert.ok(Object.isFrozen(value))
  assert.throws(()=>{ramp.stops[0].offset = .2},TypeError)
})

test('all gradient kinds preserve IDs, ties and unchanged stops across edits', () => {
  for (const ramp of [linear,radial,conic]) {
    const hard = ramp.addStop({id:'c',offset:0,color:'#f80'})
    assert.deepEqual(hard.orderedStops().map(s=>s.id),['a','c','b'])
    assert.equal(hard.getStop('a'),stops[0])
    assert.equal(hard.updateStop('a',{color:'#ffffff'}),hard)
    const crossing = hard.updateStop('a',{offset:.8})
    assert.deepEqual(crossing.orderedStops().map(s=>s.id),['c','a','b'])
    assert.deepEqual(crossing.stops.map(s=>s.id),['a','b','c'])
    assert.equal(crossing.getStop('c'),hard.getStop('c'))
    assert.equal(crossing.getStop('a').color,stops[0].color)
    assert.ok(crossing instanceof ramp.constructor)
    assert.ok(hard.removeStop('c').equals(ramp))
    assert.equal(hard.with({space:'bounds'}),hard)
    const edge = new Stroke({paint:ramp})
    assert.equal(edge.with({paint:hard.removeStop('c')}),edge)
    assert.notEqual(edge.with({paint:ramp.with({space:'local'})}),edge)
  }
})

test('geometry edits preserve independent focal points, angles and degenerate poses', () => {
  assert.deepEqual(radial.with({center:end}).focal,end)
  assert.deepEqual(radial.with({focal:start}).with({center:end}).focal,start)
  assert.equal(radial.with({radius:0}).radius,0)
  assert.deepEqual(linear.with({end:start}).end,start)
  assert.equal(conic.with({angle:-8}).angle,-8)
  assert.equal(conic.angle,0)
})

test('bad gradients and edits fail before affecting the source', () => {
  for (const offset of [-1,1.1,NaN,Infinity]) assert.throws(()=>linear.updateStop('a',{offset}),RangeError)
  assert.throws(()=>linear.addStop(stops[0]),/Duplicate/)
  assert.throws(()=>linear.removeStop('a'),RangeError)
  assert.throws(()=>linear.updateStop('bad',{offset:.5}),/Unknown/)
  assert.throws(()=>linear.removeStop('bad'),/Unknown/)
  assert.throws(()=>linear.updateStop('a',{id:'x'}),TypeError)
  assert.throws(()=>linear.with({kind:'radial'}),TypeError)
  assert.throws(()=>linear.with({space:'unknown'}),TypeError)
  assert.throws(()=>linear.with({end:{x:1,y:Infinity}}),RangeError)
  assert.throws(()=>radial.with({radius:-1}),RangeError)
  assert.throws(()=>conic.with({angle:NaN}),RangeError)
  assert.throws(()=>linear.addStop({id:'',color:'#abc',offset:.2}),TypeError)
  assert.equal(linear.orderedStops(),linear.stops)
})

test('shared style preview, cancel, grouped edit, undo and redo retain exact paint references', () => {
  const stack = new Appearance([new Fill({id:'body',paint:linear}),new Stroke({id:'edge',paint:linear})])
  const style = new Style(stack)
  const a = new Shape({},style), b = a.withGeometry({}), local = a.detach()
  const tx = new Transaction(), history = new History()
  tx.begin([style])
  style.appearance = stack.update('body',{paint:conic})
  assert.equal(b.appearance.get('body').paint,conic)
  assert.equal(b.appearance.get('edge'),stack.get('edge'))
  tx.cancel()
  assert.equal(a.appearance,stack)
  assert.equal(history.canUndo,false)
  const next = linear.updateStop('a',{color:'#f00'})
  tx.run(history,[style],()=>{
    style.appearance = stack.update('body',{paint:next}).update('edge',{paint:radial})
  })
  assert.equal(local.appearance,stack)
  assert.equal(a.appearance.get('body').paint,next)
  history.undo()
  assert.equal(b.appearance,stack)
  assert.equal(history.canUndo,false)
  history.redo()
  assert.equal(a.appearance.get('edge').paint,radial)
  assert.equal(b.appearance.get('body').paint,next)
})

test('a stop track still targets the same ID after crossing without a model write', () => {
  const offset = new Property('offset',ValueType.number,stop=>stop.offset)
  const address = new PropertyAddress('brand',offset,{path:['appearance','body','paint','stops','a']})
  const track = new Track(address,[{time:0,value:0},{time:1,value:1}])
  const frame = new EvaluationContext(.75,[track])
  const base = linear.addStop({id:'mid',offset:.5,color:'#bbb'})
  const pose = f => base.updateStop('a',{offset:f.read(address,base.getStop('a'))})
  assert.equal(pose(frame).orderedStops()[0].id,'mid')
  assert.equal(pose(frame.at(.25)).orderedStops()[0].id,'a')
  assert.equal(base.getStop('a').offset,0)
})

test('custom paint requires an immutable instance and needs no renderer', () => {
  class Grain extends Paint { kind = 'grain' }
  const grain = new Grain()
  assert.throws(()=>new Fill({paint:grain}),TypeError)
  Object.freeze(grain)
  assert.equal(new Stroke({paint:grain}).paint,grain)
})
