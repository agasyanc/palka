import test from 'node:test'
import assert from 'node:assert/strict'
import { Assets } from 'palka/assets'
import { ImagePaint, PatternPaint, imageFit } from 'palka/paint'
import { CanvasPaint } from 'palka/canvas-paint'
import { Fill, Stroke, Appearance, Style } from 'palka/appearance'
import { Matrix, Point } from 'palka/geometry'
import { RectGeometry } from 'palka/shapes'
import { Figure, studioModel } from '../examples/studio/model.js'
import { bitmapDrag, PaintModel } from '../examples/paint.js'

const source = {width:200,height:100}
const box = {x:10,y:30,width:100,height:100}
const image = new ImagePaint({asset:'a'})
const tile = new PatternPaint({asset:'a',width:40,height:30})

test('imageFit aligns excess and unused pixels in nonzero local bounds',()=>{
  assert.deepEqual(imageFit(source,box),new Matrix(1,0,0,1,-40,30))
  assert.deepEqual(imageFit(source,box,'contain'),new Matrix(.5,0,0,.5,10,55))
  assert.deepEqual(imageFit(source,box,'stretch'),new Matrix(.5,0,0,1,10,30))
  assert.deepEqual(imageFit(source,box,'none',{x:1,y:0}),new Matrix(1,0,0,1,-90,30))
  assert.deepEqual(imageFit(source,box,'cover',{x:0,y:1}),Matrix.translation(10,30))
  assert.deepEqual(imageFit({...source,width:50},box,'cover',{x:.5,y:1}),new Matrix(2,0,0,2,10,-70))
  assert.ok(!imageFit(source,{...box,width:0},'contain').isInvertible)
  assert.ok(imageFit(source,{...box,height:0},'cover').isInvertible)
})

test('image and tile compose fit, scale and immutable local transforms in order',()=>{
  const transform = Matrix.translation(20,40).rotate(.4)
  const copy = transform.clone()
  const position = {x:.2,y:.8}
  const moved = image.with({transform,position})
  transform.tx++
  position.x = 0
  assert.ok(Object.isFrozen(moved) && Object.isFrozen(moved.transform) && Object.isFrozen(moved.position))
  assert.equal(moved.position.x,.2)
  assert.deepEqual(moved.matrix(source,box),copy.multiply(imageFit(source,box,'cover',moved.position)))
  assert.deepEqual(moved.with({space:'local'}).matrix(source),copy)
  assert.deepEqual(tile.matrix(source),Matrix.scale(.2,.3))
  const relative = tile.with({space:'bounds',width:.4,height:.3,transform:copy})
  assert.deepEqual(relative.matrix(source,box),copy.multiply(new Matrix(100,0,0,100,10,30)).scale(.002,.003))
  assert.equal(tile.with({width:40}),tile)
  assert.equal(moved.with({transform:copy}),moved)
  assert.equal(new Fill({paint:image}).paint,image)
  assert.equal(new Stroke({paint:tile}).paint,tile)
  assert.notEqual(tile.with({asset:'b'}),tile)
})

test('invalid paint values cannot enter history',()=>{
  for (const patch of [{fit:'clamp'},{position:{x:-1,y:0}},{asset:''},{space:'screen'},{transform:Matrix.scale(0,0)}])
    assert.throws(()=>image.with(patch))
  for (const patch of [{repeat:'bad'},{width:0},{height:Infinity},{position:{x:1,y:1}}])
    assert.throws(()=>tile.with(patch))
  assert.throws(()=>imageFit({width:NaN,height:1},box),RangeError)
  assert.throws(()=>image.matrix(source),RangeError)
})

function context() {
  return {createPattern(source,repeat) {
    return {source,repeat,setTransform(value){ this.matrix = value }}
  }}
}

test('Canvas adapters borrow by context, snapshot, paint and numeric bounds without loading',async ()=>{
  const ctx = context(), assets = new Assets(), paints = new CanvasPaint({assets})
  assert.equal(new CanvasPaint().supports(image),false)
  let calls = 0
  assets.lazy('a',()=>{calls++; return source})
  assert.equal(paints.resolve(ctx,image,box),null)
  assert.equal(calls,0)
  const loading = assets.load('a')
  assert.equal(paints.resolve(ctx,image,box),null)
  await loading
  const mutable = {...box}
  const original = paints.resolve(ctx,image,mutable)
  assert.equal(original.repeat,'no-repeat')
  assert.deepEqual(original.matrix,{a:1,b:0,c:0,d:1,e:-40,f:30})
  assert.equal(paints.resolve(ctx,image,box),original)
  mutable.x++
  assert.notEqual(paints.resolve(ctx,image,mutable),original)
  assert.equal(original.matrix.e,-40)
  const first = paints.resolve(ctx,tile)
  assert.equal(paints.resolve(ctx,tile,mutable),first)
  assert.notEqual(paints.resolve(context(),tile),first)
  assert.equal(paints.resolve(ctx,tile.with({repeat:'repeat-y'})).repeat,'repeat-y')
  assets.touch('a')
  assert.notEqual(paints.resolve(ctx,tile),first)
  assets.unload('a')
  assert.equal(paints.resolve(ctx,tile),null)
  assets.register('a',{width:20,height:30})
  assert.equal(paints.resolve(ctx,tile).matrix.a,2)
  assert.equal(paints.resolve(ctx,image.with({fit:'stretch'}),{...box,width:0}),null)
  assets.remove('a')
  assert.equal(paints.resolve(ctx,tile),null)
})

test('Studio: a linked image, a local pattern and Undo restore links and preserve geometry',()=>{
  const style = new Style(new Appearance([new Fill({id:'body',paint:'#fff'}),new Stroke({id:'edge',paint:'#000'})]))
  const a = new Figure(new RectGeometry(60,40),style), b = new Figure(new RectGeometry(15,10),style)
  const m = studioModel([a,b])
  m.selection.select([a])
  m.recolor(image,true)
  const shared = style.appearance
  assert.equal(b.appearance.get('edge').paint,image)
  m.recolor(tile)
  assert.equal(a.shape.style,null)
  assert.equal(a.appearance.get('body').paint,tile)
  assert.equal(b.appearance,shared)
  m.history.undo()
  assert.equal(a.shape.style,style)
  m.history.undo()
  assert.equal(b.color,'#ffffff')
  m.history.redo()
  m.history.redo()
  assert.equal(a.appearance.get('edge').paint,tile)
  assert.equal(b.appearance,shared)
  m.convert()
  assert.equal(a.clone().appearance,a.appearance)
  assert.equal(new Figure(b.geometry,image).appearance.get('body').paint,image)
})

test('Paint: drag previews are absolute, cancellable and preserve gradient stops across modes',()=>{
  const model = new PaintModel()
  const original = model.paint
  model.switchTo('pattern')
  model.transform(Matrix.rotation(.2))
  const base = model.current
  const drag = bitmapDrag(model,new Point(5,5))
  drag.begin()
  drag.update(new Point(42,22))
  drag.cancel()
  assert.equal(model.current,base)
  drag.begin()
  drag.update(new Point(9,8))
  drag.update(new Point(10,12))
  drag.commit()
  assert.deepEqual(model.current.transform,Matrix.translation(5,7).multiply(base.transform))
  model.history.undo()
  assert.equal(model.current,base)
  model.history.redo()
  model.switchTo('image')
  model.switchTo('linear')
  assert.equal(model.current,original)
})
