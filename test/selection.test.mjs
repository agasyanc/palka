import test from 'node:test'
import assert from 'node:assert/strict'
import { Selection } from 'palka/selection'
import { SceneNode } from 'palka/scene'
import { Point, Rectangle } from 'palka/geometry'
import { TransformPreview } from 'palka/preview'

test('additive edits preserve order and only changed membership emits change', () => {
  const selection = new Selection()
  const a = {}, b = {}, c = { selectable: false }
  const changes = []
  selection.watch('change', () => changes.push(selection.items))
  selection.select([a, a, c])
  selection.select(b, true)
  selection.select([b, a])
  selection.deselect(c)
  assert.equal(selection.revision, 2)
  assert.throws(() => selection.items.pop())
  selection.deselect([a, a])
  assert.equal(selection.isSelected(a), false)
  selection.clear()
  selection.clear()
  assert.deepEqual(changes, [[a], [a, b], [b], []])
  assert.equal(selection.world_bbox, null)
})

test('diagram shapes can use their own bounds and subscriptions without a scene', () => {
  class DiagramSelection extends Selection {
    boundsOf(shape) { return shape.rect }
    watchItem(shape) {
      const notify = () => this.invalidate()
      shape.listeners.add(notify)
      return () => shape.listeners.delete(notify)
    }
  }
  const a = { rect: new Rectangle(0, 0, 100, 100), listeners: new Set() }
  const b = { rect: new Rectangle(50, 50, 100, 100), listeners: new Set() }
  const first = new DiagramSelection(), second = new DiagramSelection()
  first.select(a)
  second.select(a)
  first.select(b, true)
  assert.deepEqual(first.world_bbox.to_xywh, [0, 0, 150, 150])
  assert.equal(a.listeners.size, 2)
  second.clear()
  a.rect.x = -20
  for (const notify of a.listeners) notify()
  assert.equal(first.revision, 3)
  assert.equal(second.revision, 2)
  assert.equal(first.world_bbox.width, 170)
  first.deselect()
  assert.equal(a.listeners.size + b.listeners.size, 0)
})

test('a vector editor can expand groups, exclude locked shapes and drop detached nodes', () => {
  class VectorSelection extends Selection {
    accepts(node) { return !node.locked && super.accepts(node) }
    expand(node) { return node.children.length ? node.children.filter(child => this.accepts(child)) : [node] }
  }
  const group = new SceneNode('group'), a = new SceneNode('a'), b = new SceneNode('b'), c = new SceneNode('c')
  c.locked = true
  group.add(a)
  group.add(b)
  group.add(c)
  const selection = new VectorSelection()
  selection.select([group, a, c])
  assert.deepEqual(selection.items, [a, b])
  selection.deselect(group)
  assert.deepEqual(selection.items, [])
  selection.select(group)
  group.remove(a)
  selection.cleanOrphanedItems(group)
  assert.deepEqual(selection.items, [b])
  const revision = selection.revision
  a.fire('update')
  assert.equal(selection.revision, revision)
  b.fire('update')
  assert.equal(selection.revision, revision + 1)
})

test('bounds follow preview, cancellation and parent transforms even after a renderer reads first', () => {
  class Box extends SceneNode { get bbox() { return new Rectangle(0, 0, 100, 100) } }
  const root = new SceneNode('root'), a = new Box('a'), b = new Box('b')
  root.add(a)
  root.add(b)
  b.position = new Point(50, 50)
  root.updateWorldMatrix()
  const selection = new Selection()
  selection.select([a, b])
  const original = selection.world_bbox
  assert.equal(selection.world_bbox, original)
  assert.equal(original.width, 150)
  const drag = new TransformPreview([b])
  drag.translate(new Point(20, 0))
  root.updateWorldMatrix()
  assert.equal(b.world_bbox.x, 70)
  assert.equal(selection.world_bbox.width, 170)
  drag.cancel()
  root.updateWorldMatrix()
  assert.equal(selection.world_bbox.width, 150)
  root.translate(new Point(5, 0))
  root.updateWorldMatrix()
  assert.equal(a.world_bbox.x, 5)
  assert.equal(b.world_bbox.x, 55)
  assert.equal(selection.world_bbox.x, 5)
  selection.deselect(b)
  assert.equal(selection.world_bbox.width, 100)
})
