import test from 'node:test'
import assert from 'node:assert/strict'
import { Point } from 'palka/geometry'
import { Path, translateVertex, translateHandle } from 'palka/path'

const p = (x,y) => new Point(x,y)
const vertex = { id:'a', position:p(10,20), incoming:p(-5,0), outgoing:p(10,0), mode:'aligned' }

test('a group translates once from the same snapshot with one geometry invalidation', () => {
  const path = new Path({ vertices:[vertex, {...vertex,id:'b',position:p(40,0),incoming:null}] })
  const before = [path.vertex(0),path.vertex(1)]
  const {geometryVersion,topologyVersion} = path
  const move = delta => path.apply(before.map(v => ({
    kind:'update', id:v.id, fields:translateVertex(v,delta)
  })))
  move(p(10,15))
  assert.equal(path.geometryVersion,geometryVersion+1)
  move(p(2,3))
  assert.equal(path.topologyVersion,topologyVersion)
  assert.deepEqual(path.vertex(0).position,p(12,23))
  assert.deepEqual(path.vertex(1).position,p(42,3))
  assert.equal(path.vertex(1).incoming,null)
  assert.deepEqual(path.vertex(0).outgoing,p(10,0))
  assert.deepEqual(before[0],vertex)
})

test('fixed handles keep absolute positions without inventing a missing side', () => {
  const v = {...vertex,incoming:null}
  const moved = translateVertex(v,p(6,7),{keepHandlesFixed:true})
  assert.equal(moved.mode,'free')
  assert.equal(moved.incoming,null)
  assert.deepEqual(moved.position.add(moved.outgoing),p(20,20))
  const restored = translateVertex(v,p(6,7))
  assert.equal(restored.mode,'aligned')
  assert.deepEqual(restored.outgoing,v.outgoing)
})

test('handle angle uses the final offset and the original partner length', () => {
  const delta = p(-6,3)
  const aligned = translateHandle(vertex,'outgoing',delta,{angleStep:Math.PI/4})
  assert.ok(Math.abs(aligned.outgoing.x-aligned.outgoing.y)<1e-10)
  assert.ok(Math.abs(aligned.outgoing.length()-5)<1e-10)
  assert.ok(Math.abs(aligned.incoming.length()-5)<1e-10)
  assert.ok(aligned.incoming.dot(aligned.outgoing)<0)
  const free = translateHandle(vertex,'outgoing',delta,{mode:'free'})
  assert.deepEqual(free.incoming,p(-5,0))
  assert.deepEqual(free.outgoing,p(4,3))
  assert.equal(free.mode,'free')
  const mirrored = translateHandle(vertex,'incoming',p(5,3),{mode:'mirrored'})
  assert.deepEqual(mirrored.outgoing,p(0,-3))
  assert.deepEqual(vertex.outgoing,p(10,0))
})

test('collapsed and absent handles stay distinct and changes apply directly to Path', () => {
  const path = new Path({vertices:[vertex]})
  path.update('a',translateHandle(path.vertex(0),'outgoing',p(-10,0)))
  assert.deepEqual(path.vertex(0).incoming,p(-5,0))
  assert.deepEqual(path.vertex(0).outgoing,p(0,0))
  const single = {...vertex,incoming:null}
  assert.equal(translateHandle(single,'outgoing',p(2,3),{mode:'mirrored'}).incoming,null)
  assert.throws(() => translateHandle(single,'incoming',p(2,3)),RangeError)
})
