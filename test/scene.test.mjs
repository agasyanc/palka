import { Point, Rectangle } from 'palka/geometry'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, SceneNode, findAncestor, traverse } from 'palka/scene'
import { Watcher } from 'palka/events'

test('ordered traversal, immutable children, and cycle rejection', () => {
  const root = new SceneNode('root')
  const a = new SceneNode('a'), b = new SceneNode('b'), c = new SceneNode('c')
  assert.ok(root instanceof Watcher)
  root.add(b)
  root.insertAt(0, a)
  a.add(c)
  assert.ok(root.contains(c))
  assert.throws(() => c.add(root))
  assert.throws(() => root.add(root))
  assert.throws(() => root.children.push(c))
  assert.throws(() => root.insertAt(-1, c))
  assert.deepEqual([...traverse(root)].map(n => n.id), ['root', 'a', 'c', 'b'])
  assert.equal(root.parent, null)
})

test('moving an attached child updates both branches before notifying either', () => {
  const a = new SceneNode(), b = new SceneNode(), child = new SceneNode()
  a.add(child)
  const changes = []
  for (const parent of [a, b]) {
    parent.watch('node:move', change => changes.push([change, a.children.length, b.children.length, child.parent]))
  }
  b.add(child)
  const change = { node: child, previousParent: a, parent: b, previousIndex: 0, index: 0 }
  assert.deepEqual(changes, [[change, 0, 1, b], [change, 0, 1, b]])
  const updates = []
  a.watch('update', () => updates.push('a'))
  b.watch('update', () => updates.push('b'))
  child.fire('update')
  child.removeFromParent()
  child.fire('update')
  assert.deepEqual(updates, ['b', 'b'])
  assert.equal(child.parent, null)
})

test('reordering uses final indices and a repeated add cannot duplicate a node', () => {
  const root = new SceneNode()
  const a = new SceneNode(), b = new SceneNode()
  const events = []
  for (const name of ['node:add', 'node:move', 'node:remove']) {
    root.watch(name, change => events.push([name, change.previousIndex, change.index]))
  }
  root.add(a)
  root.add(b, true)
  root.insertAt(1, a)
  root.add(a)
  assert.deepEqual(root.children, [b, a])
  root.remove(a)
  assert.deepEqual(events, [['node:add', -1, 0], ['node:move', 0, 1], ['node:remove', 1, -1]])
})

test('scene owns independent hit testers and releases its subscription to the shared root', () => {
  const root = new SceneNode('root')
  const scene = new Scene(root), other = new Scene(root)
  const child = new SceneNode('child')
  let updates = 0
  scene.watch('update', () => updates++)
  scene.add(child)
  child.fire('update')
  scene.remove(child, true)
  child.fire('update')
  assert.equal(updates, 2)
  scene.hitTesters.register(SceneNode, { test: () => child })
  assert.equal(other.hitTesters.resolve(child), undefined)
  assert.equal(scene.hitTesters.resolve(child).test(), child)
  scene.dispose()
  scene.dispose()
  other.add(child)
  assert.equal(updates, 2)
  assert.equal(scene.hitTesters.resolve(child), undefined)
  assert.equal(root.children[0], child)
})

test('front-to-back search skips whole branches and stops at the first match', () => {
  const scene = new Scene(new SceneNode('root'))
  const a = new SceneNode('a'), b = new SceneNode('b'), c = new SceneNode('c')
  scene.add(a)
  scene.add(b)
  b.add(c)
  const order = [...traverse(scene.root)]
  assert.deepEqual([...traverse(scene.root, { reverse: true })], order.reverse())
  const seen = []
  assert.equal(scene.find(node => {
    seen.push(node.id)
    return node === a
  }, { reverse: true, skip: node => node === b }), a)
  assert.deepEqual(seen, ['a'])
  assert.equal(scene.find(() => true, { skip: () => true }), null)
  assert.equal(scene.findChild(scene.root, node => node), b)
  assert.equal(scene.findChild(scene.root, node => node === a ? a : null), a)
  assert.equal(scene.findChild(scene.root, () => null), null)
})

test('nested transforms round trip points and rectangles and reuse inverses until the frame changes', () => {
  const parent = new SceneNode(), child = new SceneNode()
  parent.add(child)
  parent.position = new Point(100, 100)
  parent.rotation = Math.PI / 2
  parent.scale = new Point(-2, 3)
  child.position = new Point(10, 10)
  parent.updateWorldMatrix()
  const origin = child.local_to_world(Point.zero())
  assert.ok(origin.distance(new Point(70, 80)) < 1e-9)
  assert.ok(child.world_to_local(origin).distance(Point.zero()) < 1e-9)
  const rect = child.world_to_local_rect(new Rectangle(64, 76, 6, 4))
  assert.ok(Math.abs(rect.width - 2) < 1e-9 && Math.abs(rect.height - 2) < 1e-9)
  const inverse = child.invWorldMatrix
  parent.updateWorldMatrix()
  assert.equal(child.invWorldMatrix, inverse)
  parent.position.x += 50
  parent.dirtyTransform = true
  parent.updateWorldMatrix()
  assert.notEqual(child.invWorldMatrix, inverse)
  assert.ok(child.local_to_world(Point.zero()).distance(new Point(120, 80)) < 1e-9)
})

test('reparenting a clean subtree and geometry events invalidate world bounds', () => {
  class Box extends SceneNode {
    get bbox() { return new Rectangle(1, 2, 3, 4) }
    get visual_bbox() { return this.bbox.expanded(1) }
  }
  const a = new SceneNode(), b = new SceneNode(), branch = new SceneNode(), box = new Box()
  b.position.x = 20
  b.updateWorldMatrix()
  a.add(branch)
  branch.add(box)
  a.updateWorldMatrix()
  const first = box.world_bbox
  assert.equal(box.world_bbox, first)
  assert.equal(box.world_visual_bbox.x, 0)
  b.add(branch, true)
  b.updateWorldMatrix()
  assert.equal(box.world_bbox.x, 21)
  assert.equal(box.world_visual_bbox.x, 20)
  for (const event of ['preview', 'update']) {
    const before = box.world_bbox
    box.fire(event)
    assert.equal(box.hasCachedBounds, false)
    assert.notEqual(box.world_bbox, before)
  }
  branch.removeFromParent()
  branch.updateWorldMatrix()
  assert.equal(box.world_bbox.x, 1)
})

test('singular matrices preserve input coordinates without aliasing them', () => {
  const node = new SceneNode(), point = new Point(5, 6), rect = new Rectangle(1, 2, 3, 4)
  node.scale.x = 0
  node.updateWorldMatrix()
  assert.throws(() => node.invWorldMatrix)
  assert.deepEqual(node.world_to_local(point), point)
  assert.notEqual(node.world_to_local(point), point)
  assert.deepEqual(node.world_to_local_rect(rect), rect)
  assert.notEqual(node.world_to_local_rect(rect), rect)
})

test('immediate transforms compose without a gesture and notify once per change', () => {
  const parent = new SceneNode(), child = new SceneNode()
  parent.add(child)
  parent.position.x = 100
  parent.scale = new Point(-2, 2)
  parent.updateWorldMatrix()
  let updates = 0
  parent.watch('update', () => updates++)
  child.translate(new Point(-20, 0))
  child.rotate(Math.PI / 2, new Point(100, 0))
  assert.equal(child.rotation, -Math.PI / 2)
  assert.ok(child.position.distance(new Point(0, -10)) < 1e-9)
  child.scaleBy(new Point(2, -3), new Point(100, 0))
  assert.deepEqual(child.scale, new Point(2, -3))
  assert.equal(child.dirtyTransform, true)
  parent.updateWorldMatrix()
  assert.ok(child.local_to_world(Point.zero()).distance(new Point(100, 60)) < 1e-9)
  child.rotate(0)
  child.scaleBy(new Point(1, 1))
  child.translate(Point.zero())
  assert.equal(updates, 3)
  assert.equal(child.dirtyTransform, false)
})

test('findAncestor includes the start, stops at the nearest match and supports plain models', () => {
  const root = { parent: null, accepts: true }
  const group = { parent: root, accepts: true }
  const leaf = { parent: group, accepts: false }
  const seen = []
  assert.equal(findAncestor(leaf, node => { seen.push(node); return node.accepts }), group)
  assert.deepEqual(seen, [leaf, group])
  assert.equal(findAncestor(group, node => node.accepts), group)
  assert.equal(findAncestor(group.parent, node => node.accepts), root)
  assert.equal(findAncestor(leaf, () => false), null)
  assert.equal(findAncestor(null, () => assert.fail()), null)
  let deep = root
  for (let i = 0; i < 20000; i++) deep = { parent: deep }
  assert.equal(findAncestor(deep, node => node === root), root)
})

test('findChild forwards structured hits and stops on zero, including with registry overrides', () => {
  const root = new SceneNode('root'), back = new SceneNode('back'), front = new SceneNode('front')
  const scene = new Scene(root)
  scene.add(back)
  scene.add(front)
  const detail = { kind:'curve', node:back, t:0 }
  scene.hitTesters.registerDefault(SceneNode, { test: (_, node) => node })
  const pick = () => scene.findChild(root, node => scene.hitTesters.resolve(node).test({}, node))
  assert.equal(pick(), front)
  const release = scene.hitTesters.register(SceneNode, { test: (_, node) => node === front ? null : detail })
  assert.equal(pick(), detail)
  assert.equal(scene.findChild(root, node => node === front ? 0 : assert.fail('visited back')), 0)
  release()
  assert.equal(pick(), front)
  scene.dispose()
})
