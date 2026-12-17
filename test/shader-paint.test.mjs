import test from 'node:test'
import assert from 'node:assert/strict'
import { ShaderPaint, Paint } from "palka/paint"
import { Fill, Stroke, Appearance, Style } from 'palka/appearance'
import { Shape } from 'palka/shapes'
import { Color } from 'palka/color'
import { Transaction, History } from 'palka/history'
import { Property, ValueType } from 'palka/properties'
import { EvaluationContext, PropertyAddress, Track } from 'palka/animation'

test('shader bindings, colors, points and matrices are immutable value snapshots',()=>{
  const parameters = {v:[2,3],at:{x:1,y:0},ink:new Color('#123'),flip:false}
  const inputs = {mask:'logo'}
  const transform = {a:1,b:0,c:0,d:1,tx:2,ty:3}
  const paint = new ShaderPaint({shader:'wave',parameters,inputs,transform})
  parameters.v[0] = parameters.at.x = parameters.ink.r = transform.tx = 20
  inputs.mask = 'other'
  assert.equal(Paint.from(paint),paint)
  assert.equal(paint.version,1)
  assert.equal(paint.space,'bounds')
  assert.equal(paint.transform.tx,2)
  assert.equal(paint.inputs.mask,'logo')
  for (const value of [paint,paint.transform,paint.parameters,paint.inputs,...Object.values(paint.parameters)])
    assert.ok(Object.isFrozen(value))
  assert.equal(paint.with({parameters:{flip:false,ink:new Color('#123'),at:{x:1,y:0},v:[2,3]}}),paint)
  for (const patch of [{inputs},{version:2},{shader:'noise'},{parameters},{space:'local'},{transform}])
    assert.ok(!paint.equals(paint.with(patch)))
  assert.equal(paint.withParameter('flip',true).parameters.at.x,1)
  assert.equal(paint.withParameter('flip',false),paint)
})

test('shader descriptions reject invalid IDs, transforms and bindings',()=>{
  for (const patch of [{shader:' '},{version:0},{version:1.5},{space:'screen'},{inputs:{a:''}},
    {transform:{a:0,b:0,c:0,d:0,tx:0,ty:0}},{parameters:[]},{parameters:{'':2}}])
    assert.throws(()=>new ShaderPaint({shader:'wave',...patch}))
  for (const v of [null,NaN,'code',[],[Infinity],{x:1,y:NaN},()=>0])
    assert.throws(()=>new ShaderPaint({shader:'wave',parameters:{v}}))
})

test('a linked shader supports cancel, a single Undo and Redo for fill and stroke',()=>{
  const paint = new ShaderPaint({shader:'wave'})
  const stack = new Appearance([new Fill({id:'body',paint}),new Stroke({id:'edge',paint})])
  const style = new Style(stack), a = new Shape({},style), b = a.withGeometry({})
  const history = new History(), tx = new Transaction()
  const next = paint.withParameter('scale',3)
  const edit = ()=>{ style.appearance = stack.update('body',{paint:next}).update('edge',{paint:next}) }
  tx.begin([style])
  edit()
  assert.equal(a.appearance.get('body').paint,next)
  tx.cancel()
  assert.equal(b.appearance,stack)
  tx.run(history,[style],edit)
  history.undo()
  assert.equal(a.appearance,stack)
  assert.equal(history.canUndo,false)
  history.redo()
  assert.equal(b.appearance.get('edge').paint,next)
})

test('independent shader parameter frames preserve the base style',()=>{
  const paint = new ShaderPaint({shader:'wave',parameters:{scale:2}})
  const scale = new Property('scale',ValueType.number,p=>p.parameters.scale)
  const address = new PropertyAddress('brand',scale,{path:['appearance','body','paint','parameters']})
  const track = new Track(address,[{time:0,value:1},{time:2,value:5}])
  const frame = new EvaluationContext(0,[track])
  const at = t=>paint.withParameter('scale',frame.at(t).read(address,paint))
  assert.equal(at(1).parameters.scale,3)
  assert.equal(at(0).parameters.scale,1)
  assert.equal(at(.5),paint)
  assert.equal(paint.parameters.scale,2)
})
