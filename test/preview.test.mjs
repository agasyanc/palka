import test from 'node:test'
import assert from 'node:assert/strict'
import { SceneNode } from 'palka/scene'
import { Point } from 'palka/geometry'
import { TransformPreview, TransformFrame } from 'palka/preview'

test('fixed targets, absolute deltas, no updates until a changed commit', () => {
  const a = new SceneNode('a'), b = new SceneNode('b')
  let updates = 0, previews = 0
  a.watch('update', () => updates++)
  a.watch('preview', () => previews++)
  const nodes = [a, a, b]
  const drag = new TransformPreview(nodes)
  nodes.length = 0
  drag.translate(new Point(1, 0))
  drag.translate(new Point(7, 0))
  assert.equal(previews, 2)
  assert.equal(updates, 0)
  assert.equal(b.position.x, 7)
  drag.commit()
  drag.cancel()
  new TransformPreview([a]).commit()
  assert.equal(updates, 1)
  assert.equal(a.position.x, 7)
  assert.equal(TransformFrame.current(a), undefined)
})

test('inverted parent, locked angle, mirror, shear and cancellation', () => {
  const parent = new SceneNode('p'), a = new SceneNode('a')
  parent.add(a)
  parent.scale = new Point(-2, 2)
  a.position = new Point(1, 2)
  parent.updateWorldMatrix()
  const origin = new Point()
  const preview = new TransformPreview([a])
  preview.rotate(Math.PI / 2, origin, true)
  assert.equal(a.rotation, -Math.PI / 2)
  assert.deepEqual(a.position.to_xy, [2, -1])
  preview.scale(new Point(2, 3), origin)
  assert.deepEqual(a.position.to_xy, [2, 6])
  preview.mirror(true, origin)
  assert.deepEqual(a.scale.to_xy, [-1, 1])
  preview.skew(1, origin)
  assert.deepEqual(a.position.to_xy, [3, 2])
  preview.cancel()
  assert.deepEqual(a.position.to_xy, [1, 2])
  assert.deepEqual(a.scale.to_xy, [1, 1])
  const locked = new TransformFrame(a, undefined, { lockedRotation: true })
  locked.rotate(Math.PI / 2, origin, true)
  assert.equal(a.rotation, 0)
  assert.deepEqual(a.position.to_xy, [2, -1])
  locked.cancel()
})

test('overlap, stale frames and failed startup cannot release another gesture', () => {
  const a = new SceneNode('a'), b = new SceneNode('b')
  const first = new TransformFrame(a)
  assert.throws(() => new TransformPreview([b, a]), /already/)
  first.cancel()
  const second = new TransformFrame(a)
  first.translate(new Point(8, 1))
  first.commit()
  assert.equal(a.position.x, 0)
  assert.equal(TransformFrame.current(a), second)
  second.cancel()
  assert.throws(() => new TransformPreview([a, b], node => {
    if (node === b) throw Error('locked')
    return new TransformFrame(node)
  }), /locked/)
  assert.equal(TransformFrame.current(a), undefined)
})
