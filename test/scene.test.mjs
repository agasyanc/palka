import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, SceneNode, traverse } from 'palka/scene'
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

test('scene owns independent registrations and releases its subscription to the shared root', () => {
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
  scene.renderers.register(SceneNode, {})
  scene.hitTesters.register(SceneNode, { test: () => child })
  assert.equal(other.renderers.resolve(child), undefined)
  assert.equal(scene.hitTesters.resolve(child).test(), child)
  scene.dispose()
  scene.dispose()
  other.add(child)
  assert.equal(updates, 2)
  assert.equal(scene.hitTesters.resolve(child), undefined)
  assert.equal(scene.renderers.resolve(child), undefined)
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
