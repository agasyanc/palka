import test from 'node:test'
import assert from 'node:assert/strict'
import { Point, Rectangle } from 'palka/geometry'
import { GizmoGroup, nearestHandle, TransformGizmo, TransformGizmoHitTester } from 'palka/gizmo'

const tester = new TransformGizmoHitTester()
const bounds = new Rectangle(10, 20, 100, 60)
const frame = new TransformGizmo(bounds, { rotateOffset: 5 })
const hit = (x, y, target = frame) => tester.hitTest(target, new Point(x, y), 5)

test('nearestHandle preserves identity, includes the boundary and breaks ties by order', () => {
  const handles = [-2, 1, -1].map(x => ({ position: new Point(x, 0), id: x }))
  assert.equal(nearestHandle(handles, new Point(), 2), handles[1])
  assert.equal(nearestHandle(handles, new Point(), 1), handles[1])
  assert.equal(nearestHandle(handles, new Point(), 0.9), null)
  assert.equal(nearestHandle(handles, handles[2].position, 0), handles[2])
  assert.equal(nearestHandle([], new Point(), 1), null)
})

test('hit regions share the rendered geometry and scale from the opposite magnet', () => {
  for (const grip of [...frame.corners, ...frame.sides]) {
    assert.equal(hit(grip.position.x, grip.position.y), grip)
    const opposite = bounds.position_at_magnet(grip.pivot)
    assert.deepEqual(opposite, bounds.center.multiply(2).subtract(grip.position))
  }
  for (const rotation of frame.rotations) {
    assert.equal(hit(rotation.position.x, rotation.position.y), rotation)
  }
  assert.equal(hit(11, 21).axis, 'nw')
  assert.equal(hit(30, 18).axis, 'n')
  assert.equal(hit(30, 17), null)
  assert.equal(hit(40, 40).type, 'body')
  assert.equal(hit(-30, 30), null)
})

test('a width-only editor can disable the body, rotation and other grips', () => {
  const box = bounds.copy()
  const width = new TransformGizmo(box, { corners: false, sides: ['e', 'w'], rotate: false, body: false })
  box.x = 0
  assert.equal(width.bounds.x, 10)
  assert.deepEqual(width.sides.map(s => s.axis), ['e', 'w'])
  assert.equal(hit(110, 50, width).axis, 'e')
  assert.equal(hit(60, 20, width), null)
  assert.equal(hit(5, 15, width), null)
  assert.equal(hit(60, 50, width), null)
})

test('a line or point gives the body priority over coincident grips', () => {
  for (const height of [0, 60]) {
    const target = new TransformGizmo(new Rectangle(10, 20, 0, height))
    assert.equal(hit(12, 22, target).type, 'body')
    assert.equal(hit(100, 20, target), null)
  }
})

test('groups return the first hit and skip later controls and conditions', () => {
  const calls = []
  const query = { time: 23 }
  const group = new GizmoGroup([
    { hitTest(q) { calls.push(q); return null } },
    { hitTest(q) { calls.push(q); return 0 } },
    { enabled: () => assert.fail('unexpected gate'), gizmo: frame },
    { hitTest: () => assert.fail('unexpected test') }
  ])
  assert.equal(group.hitTest(query), 0)
  assert.deepEqual(calls, [query, query])
  assert.equal(new GizmoGroup([]).hitTest(query), null)
})

test('nested groups share the live query and accept a frame directly', () => {
  const query = { point: bounds.a, tolerance: 4, zoom: 1 }
  const handles = new GizmoGroup([{ gizmo: frame, enabled: q => q.zoom >= 1 }])
  const group = new GizmoGroup([handles, { hitTest: () => 'fallback' }])
  assert.equal(group.hitTest(query), frame.corners[0])
  query.zoom = 0.5
  assert.equal(group.hitTest(query), 'fallback')
  query.zoom = 2
  query.point = new Point(-100, -100)
  assert.equal(group.hitTest(query), 'fallback')
})
