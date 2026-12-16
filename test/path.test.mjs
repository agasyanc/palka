import test from 'node:test'
import assert from 'node:assert/strict'
import { Path, splitSegment } from 'palka/path'
import { Point } from 'palka/geometry'
import { cubicPoint } from 'palka/bezier'

const p = (x, y) => new Point(x, y)
const rows = path => Array.from({length: path.size}, (_, i) => path.vertex(i))
const version = path => [path.geometryVersion, path.topologyVersion]
const draw = path => {
  const calls = []
  path.writeTo({
    moveTo: (...xy) => calls.push(['M', ...xy]),
    lineTo: (...xy) => calls.push(['L', ...xy]),
    bezierCurveTo: (...xy) => calls.push(['C', ...xy]),
    closePath: () => calls.push(['Z'])
  })
  return calls
}

test('protect inputs and snapshots, keep stable identity and version topology separately', () => {
  const path = new Path()
  const pos = p(1,2)
  const a = path.add(pos)
  pos.x = 50
  assert.equal(a.position.x, 1)
  assert.throws(() => { a.position.x = 15 }, TypeError)
  path.update(a.id, {position:p(3,4)})
  assert.deepEqual(version(path), [2,1])
  assert.equal(a.position.x, 1)
  path.update(a.id, {outgoing:p(0,0)})
  assert.deepEqual(version(path), [3,2])
  path.update(a.id, {outgoing:null})
  assert.deepEqual(version(path), [4,3])
  assert.equal(path.indexOf(a.id),0)
  assert.equal(path.indexOf('gone'),-1)
  const copy = new Path({vertices:rows(path)})
  assert.notEqual(copy.add(p(5,6)).id,a.id)
  assert.throws(() => new Path({vertices:[a,a]}))
})

test('invalid batches leave coordinates, topology, order and versions untouched', () => {
  const path = new Path()
  const a = path.add(p(1,1)), b = path.add(p(2,2))
  for (const invalid of [
    {kind:'insert', after:a.id, vertex:b},
    {kind:'update', id:b.id, fields:{position:p(Infinity,0)}},
    {kind:'insert', after:'gone', vertex:{...b,id:'c'}},
    {kind:'update', id:'missing', fields:{mode:'free'}},
    {kind:'remove', id:'missing'}
  ]) {
    assert.throws(() => path.apply([{kind:'update',id:a.id,fields:{position:p(0,0)}},
      {kind:'close', closed:true}, invalid]))
    assert.deepEqual(rows(path), [a,b])
    assert.deepEqual(version(path), [2,2])
    assert.equal(path.closed,false)
  }
  path.apply([{kind:'remove',id:a.id},{kind:'insert',after:b.id,vertex:a},
    {kind:'update',id:a.id,fields:{position:p(5,6)}}])
  assert.equal(path.indexOf(a.id),1)
  assert.deepEqual(path.vertex(1).position,p(5,6))
  assert.deepEqual(version(path), [3,3])
})

test('split a line with a reusable ID and replay the same plan after undo', () => {
  let seq = 0
  const path = new Path({createId: () => 'id'+seq++})
  const a = path.add(p(0,0)), b = path.add(p(12,6))
  const changes = splitSegment(path,0,0.25,'inserted')
  assert.deepEqual(rows(path),[a,b])
  path.apply(changes)
  assert.deepEqual(draw(path),[['M',0,0],['L',3,1.5],['L',12,6]])
  path.remove('inserted')
  path.apply(changes)
  assert.deepEqual(rows(path).map(v => v.id),[a.id,'inserted',b.id])
  assert.throws(() => path.apply(changes))
  for (const t of [NaN,0,1,-1,2]) assert.throws(() => path.split(0,t))
  assert.throws(() => path.split(2,0.5))
})

test('split a closing cubic once, preserve the curve and the first vertex', () => {
  const path = new Path()
  const a = path.add(p(0,0)), b = path.add(p(100,0))
  path.update(a.id,{incoming:p(0,100)})
  path.update(b.id,{outgoing:p(0,100)})
  path.close()
  const versionBefore = version(path)
  const mid = path.split(1,0.5)
  assert.equal(mid.mode,'aligned')
  assert.deepEqual(mid.position,p(50,75))
  assert.deepEqual(version(path),versionBefore.map(v => v+1))
  assert.equal(path.vertex(0).id,a.id)
  assert.deepEqual(draw(path),[['M',0,0],['L',100,0],
    ['C',100,50,75,75,50,75],['C',25,75,0,50,0,0],['Z']])
  path.open()
  assert.equal(draw(path).length,3)
})

test('one-sided curves keep a collapsed control distinct from a missing line handle', () => {
  const path = new Path()
  const a = path.add(p(0,0)), b = path.add(p(100,20))
  path.update(a.id,{outgoing:p(60,40)})
  const m = path.split(0,0.3)
  assert.ok(m.position.distance(cubicPoint({p0:a.position,p1:p(60,40),p2:b.position,p3:b.position},0.3)) < 1e-12)
  assert.deepEqual(path.vertex(2).incoming,p(0,0))
  assert.equal(draw(path).filter(c=>c[0]==='C').length,2)
})

test('mixed edits resolve IDs in the current order without rebuilding the map', () => {
  const path = new Path()
  const a = path.add(p(1,1)), b = path.add(p(2,2)), c = path.add(p(3,3))
  path.apply([
    {kind:'insert', after:null, vertex:{...a,id:'first'}},
    {kind:'remove', id:b.id},
    {kind:'insert', after:'first', vertex:b},
    {kind:'update', id:b.id, fields:{position:p(5,6)}},
    {kind:'update', id:c.id, fields:{mode:'aligned'}}
  ])
  assert.deepEqual(rows(path).map(v => v.id), ['first',b.id,a.id,c.id])
  assert.deepEqual(rows(path).map(v => path.indexOf(v.id)),[0,1,2,3])
  assert.deepEqual(path.vertex(1).position,p(5,6))
  assert.equal(path.vertex(3).mode,'aligned')
})
