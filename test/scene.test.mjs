import test from 'node:test'
import assert from 'node:assert/strict'
import { SceneNode, traverse } from 'palka/scene'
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
