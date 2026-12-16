import test from 'node:test'
import assert from 'node:assert/strict'
import { PenTool, Path } from 'palka/path'
import { Point } from 'palka/geometry'

const p = (x,y) => new Point(x,y)

test('PenTool separates screen slop from local coordinates and commits only once', () => {
  const pen = new PenTool(), path = new Path()
  assert.throws(() => new PenTool(-1), RangeError)
  pen.pointerdown(p(5,5), { kind:'insert', after:null, id:'a', position:p(10,20) })
  assert.equal(pen.pointerdrag(p(8,5),p(90,60)),null)
  assert.equal(path.size,0)
  path.apply(pen.pointerup())
  assert.equal(path.vertex(0).outgoing,null)
  assert.deepEqual(pen.pointerup(),[])
  const next = pen.place(p(90,24),path.vertex(0).position,true)
  assert.equal(next.y,20)
  pen.pointerdown(p(0,0), { kind:'insert', after:'a', id:'b', position:next })
  const free = pen.pointerdrag(p(5,0),next.add(p(5,9)),{alt:true,shift:true})
  assert.deepEqual(free.outgoing,p(0,9))
  assert.deepEqual(free.incoming,p(0,0))
  const preview = pen.pointerdrag(p(1,0),next.add(p(9,5)),{shift:true})
  assert.deepEqual(preview.incoming,p(-9,0))
  path.apply(pen.pointerup())
  assert.deepEqual(path.vertex(1),preview)
})

test('PenTool previews closure and a pull as one plan and cancels without changing the path', () => {
  const pen = new PenTool(), path = new Path()
  const vertex = path.add(p(0,0))
  path.add(p(10,0))
  const target = { kind:'edit', vertex, close:true }
  pen.pointerdown(p(0,0),target)
  pen.pointerdrag(p(5,0),p(10,0))
  pen.deactivate()
  assert.deepEqual(pen.pointerup(),[])
  assert.equal(path.closed,false)
  pen.pointerdown(p(0,0),target)
  pen.pointerdrag(p(5,0),p(10,0))
  path.apply(pen.pointerup())
  assert.equal(path.closed,true)
  assert.deepEqual(path.vertex(0).incoming,p(-10,0))
  pen.pointerdown(p(0,0),{kind:'edit', vertex:path.vertex(0), side:'incoming'})
  const detached = pen.pointerdrag(p(0,10),p(0,10),{alt:true})
  assert.deepEqual(detached.outgoing,p(10,0))
  assert.equal(detached.mode,'free')
  assert.deepEqual(pen.pointerdrag(p(0,10),p(0,10)).outgoing,p(0,-10))
  assert.equal(pen.cancel(),true)
  assert.equal(pen.cancel(),false)
})
