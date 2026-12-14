import test from 'node:test'
import assert from 'node:assert/strict'
import { RenderPipeline } from 'palka/rendering'

class Item {
  constructor(id, ...children) { this.id = id; this.children = children }
}
class Child extends Item {}
const record = { render(log, node) { log.push(node.id) } }

test('ordered traversal crosses unregistered groups and prunes hidden and culled branches', () => {
  const hidden = new Item('hidden', new Item('hidden child'))
  hidden.visible = false
  const root = { children: [new Item('A', new Child('B')), hidden, new Item('far', new Item('C')), new Item('D')] }
  const visited = []
  const pipeline = new RenderPipeline({
    visible(log, node) { visited.push(node.id); return node.id !== 'far' }
  })
  pipeline.register(Item, record)
  const log = []
  pipeline.render(log, root)
  assert.deepEqual(log, ['A', 'B', 'D'])
  assert.deepEqual(visited, [undefined, 'A', 'B', 'far', 'D'])
})

test('custom order, derived context and direct dispatch visit each requested node once', () => {
  const root = new Item('A', new Item('B', new Item('C')), new Item('D'))
  const pipeline = new RenderPipeline({
    renderNode(depth, node) {
      pipeline.renderChildren(depth + 1, node)
      pipeline.draw(depth, node)
    }
  })
  const log = []
  const handler = { render(depth, node) { log.push([depth, node.id]) } }
  pipeline.register(Item, handler)
  pipeline.render(0, root)
  assert.deepEqual(log, [[2, 'C'], [1, 'B'], [1, 'D'], [0, 'A']])
  log.length = 0
  assert.equal(pipeline.draw(0, root), handler)
  assert.deepEqual(log, [[0, 'A']])
})

test('independent pipelines can render the same subtree with different output and defaults', () => {
  const item = new Child('A')
  const labels = new RenderPipeline()
  const commands = new RenderPipeline()
  labels.registerDefault(Item, record)
  commands.register(Item, { render(queue, node) { queue.push(['paint', node.id]) } })
  const release = labels.register(Item, { render(text, node) { text.push(node.id.toLowerCase()) } })
  const text = [], queue = []
  labels.render(text, item)
  commands.render(queue, item)
  release()
  labels.render(text, item)
  assert.deepEqual(text, ['a', 'A'])
  assert.deepEqual(queue, [['paint', 'A']])
})
