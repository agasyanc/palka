import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix, Point } from 'palka/geometry'
import { CanvasPaint } from 'palka/canvas-paint'
import { Paint, SolidPaint, LinearGradient, RadialGradient, ConicGradient, paintTransform } from 'palka/paint'

const stops = [{id:'end',offset:1,color:'#00f'},{id:'start',offset:0,color:'#f00'}]
const box = {x:-10,y:15,width:120,height:60}
const center = {x:.5,y:.5}
const ramp = new LinearGradient({start:{x:0,y:0},end:{x:1,y:0},stops})
function context() {
  const gradient = (...args) => ({
    args, stops:[], addColorStop(offset,color) { this.stops.push([offset,color]) }
  })
  return {createLinearGradient:gradient,createRadialGradient:gradient,createConicGradient:gradient}
}

test('control points map from bounds through a local paint transform and then to the target',()=>{
  const transform = Matrix.translation(2,3).scale(2,3)
  const paint = ramp.with({transform})
  transform.tx = 10
  assert.ok(Object.isFrozen(paint.transform))
  assert.equal(paint.with({transform:paint.transform.clone()}),paint)
  const frame = Matrix.translation(100,50).scale(-2,3)
  assert.deepEqual(paintTransform(paint,box).transformPoint(center),new Point(102,138))
  assert.deepEqual(paintTransform(paint,box,frame).transformPoint(center),new Point(-104,464))
  assert.deepEqual(paintTransform({space:'local'},null,frame),frame)
  assert.deepEqual(paintTransform({space:'local'},box),new Matrix())
  assert.throws(()=>paintTransform(ramp),RangeError)
  assert.throws(()=>paintTransform(ramp,{...box,width:-1}),RangeError)
  assert.throws(()=>paintTransform({space:'screen'},box),TypeError)
  assert.throws(()=>ramp.with({transform:Matrix.scale(0,1)}))
  assert.throws(()=>ramp.with({transform:Matrix.translation(NaN,0)}))
})

test('linear endpoints, sorted stops and collapsed geometry keep Studio semantics',()=>{
  const paints = new CanvasPaint(), ctx = context()
  const g = paints.resolve(ctx,ramp,box)
  assert.deepEqual(g.args,[-10,15,110,15])
  assert.deepEqual(g.stops.map(([offset])=>offset),[0,1])
  const local = ramp.with({space:'local',transform:Matrix.translation(5,2).scale(-2,1)})
  assert.deepEqual(paints.resolve(ctx,local).args,[5,2,3,2])
  assert.equal(paints.resolve(ctx,local),paints.resolve(ctx,local,box))
  assert.equal(paints.resolve(ctx,ramp,{...box,width:0}),g.stops[1][1])
  assert.equal(paints.resolve(ctx,ramp.with({start:ramp.end}),box),g.stops[1][1])
  assert.throws(()=>paints.resolve(ctx,ramp),RangeError)
})

test('radial and conic use the short side and angle independently from bounds aspect ratio',()=>{
  const paints = new CanvasPaint(), ctx = context()
  const radial = new RadialGradient({center,radius:.5,focal:{x:0,y:1},stops})
  const conic = new ConicGradient({center,angle:.2,stops})
  assert.deepEqual(paints.resolve(ctx,radial,box).args,[-10,75,0,50,45,30])
  const transform = Matrix.translation(4,5).scale(2,2)
  assert.deepEqual(paints.resolve(ctx,radial.with({transform}),box).args,[-16,155,0,104,95,60])
  assert.equal(typeof paints.resolve(ctx,radial.with({radius:0}),box),'string')
  assert.deepEqual(paints.resolve(ctx,conic,box).args,[.2,50,45])
  const rotated = conic.with({space:'local',center:{x:0,y:0},transform:Matrix.rotation(.6)})
  assert.ok(Math.abs(paints.resolve(ctx,rotated).args[0]-.8)<1e-10)
  const ellipse = radial.with({transform:Matrix.scale(2,3)})
  assert.equal(paints.supports(ellipse),false)
  assert.equal(paints.resolve(ctx,ellipse,box),null)
  const reflected = paints.resolve(ctx,conic.with({transform:Matrix.scale(1,-1)}),box)
  assert.deepEqual(reflected.args,[-.2,50,-45])
  assert.equal(reflected.stops[0][1],paints.resolve(ctx,conic,box).stops[1][1])
})

test('cache tracks numeric bounds, two sizes, paint identity and context independently',()=>{
  const ctx = context(), paints = new CanvasPaint()
  const mutable = {...box}
  const a = paints.resolve(ctx,ramp,mutable)
  mutable.x++
  const b = paints.resolve(ctx,ramp,mutable)
  assert.notEqual(a,b)
  assert.equal(paints.resolve(ctx,ramp,box),a)
  assert.equal(paints.resolve(ctx,ramp,{...mutable}),b)
  assert.notEqual(paints.resolve(context(),ramp,box),a)
  assert.notEqual(paints.resolve(ctx,ramp.updateStop('end',{color:'#000'}),box),a)
  paints.resolve(ctx,ramp,{...box,height:50})
  assert.notEqual(paints.resolve(ctx,ramp,box),a)
})

test('registry overrides are isolated, reversible and custom sources remain live',()=>{
  const ctx = context(), paints = new CanvasPaint(), other = new CanvasPaint()
  const solid = new SolidPaint('#fff')
  const original = paints.resolve(ctx,solid)
  const stale = paints.register(SolidPaint,{create:()=>'a'})
  const stop = paints.register(SolidPaint,{create:()=>'b'})
  stale()
  assert.equal(paints.resolve(ctx,solid),'b')
  assert.equal(other.resolve(ctx,solid),original)
  stop()
  assert.equal(paints.resolve(ctx,solid),original)
  class Texture extends Paint { kind = 'texture' }
  const texture = Object.freeze(new Texture())
  assert.equal(paints.resolve(ctx,texture),null)
  let calls = 0
  const release = paints.register(Texture,{create:(context,paint,bounds)=>{
    assert.equal(context,ctx)
    assert.equal(paint,texture)
    assert.equal(bounds,box)
    return String(++calls)
  }})
  assert.ok(paints.supports(texture))
  assert.equal(paints.resolve(ctx,texture,box),'1')
  assert.equal(paints.resolve(ctx,texture,box),'2')
  release()
  assert.equal(paints.supports(texture),false)
})
