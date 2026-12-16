import test from 'node:test'
import assert from 'node:assert/strict'
import { Point, snapDirection } from 'palka/geometry'
import { autoHandles, moveHandle, cubicDerivative, cubicArcLength } from 'palka/bezier'
import { Motion } from 'palka/motion'

const p = (x=0, y=0) => new Point(x,y)
const zero = p()
const pair = {incoming:p(-6,-8), outgoing:p(3,4)}
const close = (actual, expected, tolerance=1e-10) =>
  assert.ok(actual.distance(expected) < tolerance, actual + ' vs ' + expected)

test('free moves either side from the same initial state without aliasing the inputs', () => {
  const offset = p(20,-5)
  const moved = moveHandle(pair,'incoming',offset)
  assert.deepEqual(moved,{ incoming:offset, outgoing:pair.outgoing })
  moved.incoming.x = 0
  moved.outgoing.y = 0
  assert.deepEqual(offset,p(20,-5))
  assert.deepEqual(pair.outgoing,p(3,4))
  assert.deepEqual(moveHandle(pair,'outgoing',zero,'free'),{ incoming:pair.incoming, outgoing:zero })
})

test('aligned rotates the opposite handle at its own length on both sides', () => {
  const a = moveHandle(pair,'outgoing',p(0,20),'aligned')
  assert.deepEqual(a,{incoming:p(0,-10),outgoing:p(0,20)})
  const b = moveHandle(pair,'incoming',p(-8,6),'aligned')
  close(b.outgoing,p(4,-3))
  assert.deepEqual(b.incoming,p(-8,6))
  const tiny = moveHandle({incoming:p(.2,0), outgoing:zero},'outgoing',p(0,1e-200),'aligned')
  close(tiny.incoming,p(0,-.2))
})

test('mirrored reflects the new offset and collapses both handles at the origin', () => {
  assert.deepEqual(moveHandle(pair,'outgoing',p(-7,9),'mirrored'),{incoming:p(7,-9),outgoing:p(-7,9)})
  assert.deepEqual(moveHandle(pair,'incoming',p(0,-3),'mirrored'),{incoming:p(0,-3),outgoing:p(0,3)})
  assert.deepEqual(moveHandle(pair,'incoming',zero,'mirrored'),{incoming:zero,outgoing:zero})
})

test('a collapsed aligned drag keeps the other vector and a collapsed opposite stays collapsed', () => {
  assert.deepEqual(moveHandle(pair,'incoming',zero,'aligned'),{incoming:zero,outgoing:pair.outgoing})
  assert.deepEqual(moveHandle({incoming:zero,outgoing:zero},'outgoing',p(5,6),'aligned').incoming,zero)
})

test('local contour handles work with angle snapping, temporary detachment and a short-handle policy', () => {
  const anchor = p(100,100)
  const initial = {incoming:p(50,100).subtract(anchor),outgoing:p(150,100).subtract(anchor)}
  const delta = snapDirection(p(140,130).subtract(anchor), Math.PI/4)
  const align = moveHandle(initial,'outgoing',delta,'aligned')
  const d = 50/Math.sqrt(2)
  close(anchor.add(align.incoming),p(100-d,100-d))
  const free = moveHandle(initial,'outgoing',delta,'free')
  close(anchor.add(free.incoming),p(50,100))
  const short = {incoming:p(-.5,0),outgoing:initial.outgoing}
  const mode = short.incoming.length() < 1 ? 'mirrored' : 'aligned'
  close(moveHandle(short,'outgoing',delta,mode).incoming,delta.multiply(-1))
})

test('centripetal spacing weights unequal chords and tension scales both handles', () => {
  const a = p(-4,0), b = p(), c = p(0,9)
  const handles = autoHandles(a,b,c)
  close(handles.incoming,p(-.8,-.8))
  close(handles.outgoing,p(1.2,1.2))
  const half = autoHandles(a,b,c,{tension:.5})
  close(half.incoming,handles.incoming.multiply(.5))
  close(half.outgoing,handles.outgoing.multiply(.5))
  assert.deepEqual(autoHandles(a,b,c,{tension:1}),{incoming:zero,outgoing:zero})
  const offset = p(500,-270)
  assert.deepEqual(autoHandles(a.add(offset),b.add(offset),c.add(offset)),handles)
})

test('open ends, repeated points, reversals and tiny segments stay finite and local', () => {
  const a = p(2,3), b = p(11,3)
  assert.deepEqual(autoHandles(null,a,b),{incoming:zero,outgoing:p(3,0)})
  assert.deepEqual(autoHandles(a,b,null),{incoming:p(-3,0),outgoing:zero})
  assert.deepEqual(autoHandles(a,a,b),autoHandles(null,a,b))
  assert.deepEqual(autoHandles(a,b,b),autoHandles(a,b,null))
  for (const handles of [autoHandles(null,a,null),autoHandles(a,a,a),autoHandles(b,a,b)]) {
    assert.deepEqual(handles,{incoming:zero,outgoing:zero})
  }
  const tiny = autoHandles(p(-1e-200,0),zero,p(1e100,0))
  assert.ok(tiny.incoming.length() > 0 && tiny.incoming.length() < 1e-200)
  assert.ok(Number.isFinite(tiny.outgoing.length()))
  const flat = Motion.cubic(autoHandles(b,a,a).outgoing,autoHandles(a,a,b).incoming)
  assert.equal(cubicArcLength(flat.segment(a,a)),0)
})

test('closed paths join with continuous tangents in centripetal knot time', () => {
  const points = [p(),p(2,4),p(21,3),p(3,-1)]
  const at = i => points[(i+points.length)%points.length]
  const handles = points.map((b,i) => autoHandles(at(i-1),b,at(i+1)))
  const segments = points.map((b,i) => Motion.cubic(handles[i].outgoing,
    handles[(i+1)%points.length].incoming).segment(b,at(i+1)))
  for (let i=0; i<points.length; i++) {
    const incoming = cubicDerivative(segments[(i+points.length-1)%points.length],1)
    const outgoing = cubicDerivative(segments[i],0)
    close(incoming.divide(Math.sqrt(at(i-1).distance(at(i)))),outgoing.divide(Math.sqrt(at(i).distance(at(i+1)))))
  }
})

test('invalid inputs never produce handles with nonfinite coordinates', () => {
  for (const tension of [-.01,1.1,NaN,Infinity]) assert.throws(() => autoHandles(null,zero,null,{tension}),RangeError)
  assert.throws(() => autoHandles(null,p(NaN,1),zero),RangeError)
  assert.throws(() => autoHandles(p(-1e308),p(1e308),null),RangeError)
  assert.throws(() => moveHandle(pair,'outgoing',p(Infinity,1)),RangeError)
  assert.throws(() => moveHandle(pair,'outgoing',zero,'unknown'),RangeError)
  assert.throws(() => moveHandle(pair,'unknown',zero),RangeError)
})
