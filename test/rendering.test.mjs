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

test('runs preserve order, filter visibility and stop at a different handler, branch or ineligible leaf', () => {
  const pipeline = new RenderPipeline({ visible: (_, n) => n.id !== 'far' })
  const batch = {
    ...record,
    canBatch: (_, n) => n.id !== 'special',
    renderBatch(log, nodes) { log.push(nodes.map(n => n.id).join('')) }
  }
  pipeline.register(Item, batch)
  pipeline.register(Child, { ...batch })
  const log = []
  pipeline.renderSiblings(log, [new Item('skip'), new Item('a'), new Item('far'), new Item('b'),
    new Child('c'), new Child('d'), new Item('e'), new Item('special'), new Item('f'),
    new Item('g', new Item('h'), new Item('i')), new Item('j'), new Item('k'), new Item('skip')], 1, 12)
  assert.deepEqual(log, ['ab', 'cd', 'e', 'special', 'f', 'g', 'hi', 'jk'])
})

test('custom draws require explicit consent and nested calls have independent runs', () => {
  for (const allow of [false, true]) {
    const log = []
    const pipeline = new RenderPipeline({
      renderNode(log, node) { log.push(node.id) },
      canBatch: allow ? () => true : undefined
    })
    pipeline.register(Item, {
      ...record, canBatch: () => true,
      renderBatch(log, nodes) {
        if (nodes[0].id === 'a') pipeline.renderSiblings(log, [new Item('c'), new Item('d')])
        log.push(nodes.map(n => n.id).join(''))
      }
    })
    pipeline.renderSiblings(log, [new Item('a'), new Item('b')])
    assert.deepEqual(log, allow ? ['cd', 'ab'] : ['a', 'b'])
  }
})
