import test from 'node:test'
import assert from 'node:assert/strict'
import { RectGeometry, EllipseGeometry, LineGeometry } from 'palka/shapes'
import { Path, pathBounds } from 'palka/path'
import { Point } from 'palka/geometry'

function commands(source, native = false) {
  const result = []
  const sink = {}
  for (const name of ['moveTo','lineTo','bezierCurveTo','closePath',...(native ? ['ellipse'] : [])]) {
    sink[name] = (...args) => result.push([name,...args])
  }
  source.writeTo(sink)
  return result
}

test('rectangle and directed line emit local commands and independent editable contours', () => {
  const rect = new RectGeometry(12,7)
  const line = new LineGeometry(-3,4)
  assert.deepEqual(commands(rect),[['moveTo',0,0],['lineTo',12,0],['lineTo',12,7],['lineTo',0,7],['closePath']])
  assert.deepEqual(commands(line),[['moveTo',0,0],['lineTo',-3,4]])
  assert.deepEqual(line.bounds.to_xywh,[-3,0,3,4])
  for (const shape of [rect,line]) {
    const path = shape.toPath()
    assert.equal(path.closed,shape === rect)
    assert.deepEqual(commands(shape),commands(path))
    assert.deepEqual(shape.bounds,path.bounds)
    path.update(path.vertex(0).id,{position:new Point(-50,-50)})
    assert.equal(path.bounds.x,-50)
    assert.deepEqual(commands(shape),commands(shape.toPath()))
    assert.ok(Object.isFrozen(shape))
  }
})

test('ellipse uses native commands when available and four mirrored cubics otherwise', () => {
  const ellipse = new EllipseGeometry(120,50)
  assert.deepEqual(commands(ellipse,true),[
    ['moveTo',120,25],['ellipse',60,25,60,25,0,0,Math.PI*2],['closePath']
  ])
  let i = 0
  const path = ellipse.toPath(() => 'anchor-' + ++i)
  assert.deepEqual(commands(ellipse),commands(path))
  assert.equal(path.size,4)
  assert.equal(path.closed,true)
  assert.deepEqual(path.bounds,ellipse.bounds)
  for (let j=0;j<4;j++) {
    const v = path.vertex(j)
    assert.equal(v.mode,'mirrored')
    assert.equal(v.incoming.add(v.outgoing).length(),0)
    assert.equal(v.id,'anchor-'+(j+1))
  }
  const inserted = path.split(3,.5)
  assert.equal(inserted.id,'anchor-5')
  assert.ok(Math.abs((inserted.position.x-60)/60 - Math.SQRT1_2)<1e-12)
  assert.ok(Math.abs((25-inserted.position.y)/25 - Math.SQRT1_2)<1e-12)
  assert.deepEqual(path.bounds,ellipse.bounds)
  assert.throws(() => ellipse.toPath(()=>'duplicate'),/Duplicate/)
})

test('finite dimensions include degenerate shapes and exclude invalid coordinates', () => {
  for (const Geometry of [RectGeometry,EllipseGeometry,LineGeometry]) {
    for (const n of [NaN,Infinity,-Infinity]) assert.throws(() => new Geometry(1,n),RangeError)
    for (const [w,h] of [[0,0],[0,2],[3,0]]) {
      const shape = new Geometry(w,h)
      assert.deepEqual(shape.toPath().bounds.to_xywh,[0,0,w,h])
    }
  }
  assert.throws(() => new EllipseGeometry(-1,1),RangeError)
  assert.throws(() => new RectGeometry(1,-1),RangeError)
})

test('Path.bounds caches tight local extrema, including closing edges, and invalidates on edits', () => {
  const path = new Path()
  assert.equal(path.bounds,null)
  const a = path.add(new Point(0,0))
  assert.deepEqual(path.bounds.to_xywh,[0,0,0,0])
  const b = path.add(new Point(60,0))
  path.update(a.id,{outgoing:new Point(0,80),incoming:new Point(0,-40)})
  path.update(b.id,{incoming:new Point(0,80),outgoing:new Point(0,-40)})
  const open = path.bounds
  assert.deepEqual(open.to_xywh,[0,0,60,60])
  assert.equal(path.bounds,open)
  assert.ok(Object.isFrozen(open))
  path.close()
  assert.deepEqual(path.bounds.to_xywh,[0,-30,60,90])
  assert.deepEqual(pathBounds(path),path.bounds)
  path.open()
  assert.deepEqual(path.bounds,open)
  path.update(a.id,{position:new Point(-5,0)})
  assert.equal(path.bounds.x,-5)
  path.remove(b.id)
  assert.deepEqual(path.bounds.to_xywh,[-5,0,0,0])
  path.remove(a.id)
  assert.equal(path.bounds,null)
})

test('bounds retain extrema very close to an endpoint', () => {
  const path = new LineGeometry(1,0).toPath()
  path.update(path.vertex(0).id,{outgoing:new Point(-.00001,0)})
  assert.ok(path.bounds.x < 0)
})

test('bounds of very small curves are independent of drawing units', () => {
  const path = new LineGeometry(1e-16,0).toPath()
  path.update(path.vertex(0).id,{outgoing:new Point(0,1e-16)})
  path.update(path.vertex(1).id,{incoming:new Point(0,1e-16)})
  assert.ok(Math.abs(path.bounds.height/1e-16 - .75) < 1e-12)
})

test('Shape pairs arbitrary geometry with a local stack or a live Style', async () => {
  const {Shape} = await import('palka/shapes')
  const {Appearance, Fill, Style} = await import('palka/appearance')
  const {Transaction, History} = await import('palka/history')
  const stack = new Appearance([new Fill({id:'base',paint:'#fff'})])
  const style = new Style(stack,'paper')
  const a = new Shape({radius:8},style)
  const b = a.withGeometry(new LineGeometry(10,20))
  assert.ok(Object.isFrozen(a))
  assert.equal(a.withStyle(style),a)
  assert.equal(a.withAppearance(stack),a)
  const local = a.detach()
  assert.equal(local.detach(),local)
  assert.equal(local.geometry,a.geometry)
  const next = stack.update('base',{opacity:0})
  const history = new History(), edit = new Transaction()
  const changes = []
  const stop = style.watch(value => changes.push(value))
  edit.begin([style])
  style.appearance = next
  style.appearance = next
  assert.equal(b.appearance,next)
  assert.equal(local.appearance,stack)
  edit.cancel()
  assert.equal(history.canUndo,false)
  assert.equal(a.appearance,stack)
  edit.run(history,[style],()=>{style.appearance = next})
  history.undo()
  history.redo()
  assert.deepEqual(changes,[next,stack,next,stack,next])
  stop()
  history.undo()
  assert.equal(changes.length,5)
  assert.throws(()=>new Style(stack,' '),TypeError)
  assert.throws(()=>new Shape({},null),TypeError)
  assert.throws(()=>{style.appearance = {}},TypeError)
  assert.equal(style.appearance,stack)
})
