import test from 'node:test'
import assert from 'node:assert/strict'
import { Rectangle, SpatialIndex } from 'palka/geometry'

test('spatial queries keep order, duplicates and touching zero-area bounds', () => {
  const edge = new Rectangle(3, -1, 0, 5)
  const point = new Rectangle(0, 0, 0, 0)
  const outside = new Rectangle(-2, 1, 1, 1)
  const items = [edge, outside, point, edge]
  const index = new SpatialIndex(items, item => item)
  const rect = new Rectangle(3, 3, -3, -3)
  assert.deepEqual(index.query(rect), [edge, point, edge])
  items.length = 0
  edge.x = 9
  assert.deepEqual(index.query(rect), [edge, point, edge])
  assert.deepEqual(new SpatialIndex([], item => item).query(rect), [])
})

test('custom queries prune bounds and retain the original items', () => {
  const items = Array.from({length: 128}, (_, x) => ({x}))
  const index = new SpatialIndex(items, item => new Rectangle(item.x, 0, 1, 1))
  let calls = 0
  const hits = []
  index.visit(box => {
    calls++
    return box.left <= 43 && box.right >= 43
  }, item => hits.push(item))
  assert.deepEqual(hits, [items[42], items[43]])
  assert.ok(calls < items.length)
})

test('findLast prunes, visits back to front and returns the first exact result', () => {
  const edge = new Rectangle(2, 0, 0, 2)
  const index = new SpatialIndex([0, 1, 2, 3], i => i === 2 ? new Rectangle(4, 4, 1, 1) : edge)
  const calls = []
  const hit = { t: 0.125 }
  const area = new Rectangle(0, 2, 2, 0)
  assert.equal(index.findLast(area, i => {
    calls.push(i)
    return i === 1 ? hit : null
  }), hit)
  assert.deepEqual(calls, [3, 1])
  assert.equal(index.findLast(area, () => false), false)
  assert.equal(index.findLast(area, () => 0), 0)
})

test('findLast handles empty snapshots, duplicates and rejected candidates', () => {
  const point = new Rectangle(0, 0, 0, 0)
  assert.equal(new SpatialIndex([], x => x).findLast(point, assert.fail), null)
  const index = new SpatialIndex([point, point], x => x)
  point.x = 1
  assert.equal(index.findLast(point, assert.fail), null)
  let calls = 0
  assert.equal(index.findLast(Rectangle.ZERO, item => {
    assert.equal(item, point)
    calls++
    return null
  }), null)
  assert.equal(calls, 2)
})
