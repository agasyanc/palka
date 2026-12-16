import test from 'node:test'
import assert from 'node:assert/strict'
import { ShapeTool, Tools } from 'palka/tools'
import { Circle } from 'palka/geometry'

const at = (worldX, worldY, screenX = worldX, screenY = worldY) => ({ worldX, worldY, screenX, screenY })

test('click size is in world units, threshold is in logical pixels and release consumes the preview', () => {
  const tool = new ShapeTool('box', r => r, { clickSize: 20, threshold: 5 })
  tool.pointerdown(at(1, 2))
  tool.pointerdrag(at(101, 202, 4, 6))
  assert.equal(tool.dragging, false)
  assert.deepEqual(tool.preview.to_xywh, [-9, -8, 20, 20])
  const preview = tool.preview
  assert.equal(tool.pointerup(), preview)
  assert.equal(tool.pointerup(), null)
  assert.equal(tool.preview, null)
  for (const options of [{ threshold: -1 }, { clickSize: 0 }, { threshold: NaN }, { clickSize: Infinity }])
    assert.throws(() => new ShapeTool('box', r => r, options), RangeError)
})

test('constraints are reversible across quadrants and on either axis', () => {
  const tool = new ShapeTool('ellipse', r => new Circle(r.center.x, r.center.y, r.width / 2, r.height / 2))
  tool.pointerdown(at(20, 20))
  tool.pointerdrag(at(0, 30))
  const initial = tool.preview
  tool.setConstraints(true, false)
  assert.deepEqual(tool.preview, new Circle(10, 30, 10, 10))
  tool.setConstraints(true, true)
  assert.deepEqual(tool.preview, new Circle(20, 20, 20, 20))
  tool.setConstraints(false, false)
  assert.deepEqual(tool.preview, initial)
  tool.setConstraints(true, true)
  for (const end of [at(20, 0), at(0, 20), at(40, 20), at(20, 40)]) {
    tool.pointerdrag(end)
    assert.deepEqual(tool.preview, new Circle(20, 20, 20, 20))
  }
})

test('auto-pan replays world coordinates at the same pixel and contours stay editable', () => {
  const tool = new ShapeTool('outline', r => [r.a, r.b, r.c, r.d])
  tool.pointerdown(at(20, 30))
  tool.pointerdrag(at(100, 50))
  tool.pointerdrag(at(120, 70, 100, 50))
  const path = tool.pointerup()
  assert.deepEqual(path.map(p => p.x).sort((a,b) => a-b), [20, 20, 120, 120])
  path[0].x += 3
  assert.notEqual(path[0].x, path[3].x)
  assert.equal(tool.dragging, false)
})

test('Escape and temporary mode changes discard gestures and ignore late events', () => {
  const tool = new ShapeTool('box', r => r)
  const tools = new Tools({}, [tool, { name: 'hand' }])
  tool.pointerdown(at(0, 0))
  assert.equal(tools.cancel(), true)
  tool.pointerdrag(at(50, 80))
  assert.equal(tool.pointerup(), null)
  tool.setConstraints(true, true)
  tool.pointerdown(at(5, 5))
  tools.temporary('hand')()
  assert.equal(tool.centered, false)
  assert.equal(tool.start, null)
  assert.equal(tool.pointerup(), null)
})
