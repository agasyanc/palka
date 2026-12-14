import test from 'node:test'
import assert from 'node:assert/strict'
import { Renderer, HitTester, Scene, SceneNode, traverse } from 'palka/scene'
import { Registry } from 'palka/registry'

test('independent rendering and picking work on an external model without a canvas', () => {
  class Row { start = 2; end = 5 }
  class Label extends Renderer {
    render(prefix, row) { return prefix + row.start }
  }
  class Interval extends HitTester {
    test(offset, row) {
      return offset >= row.start && offset < row.end ? { row, offset } : null
    }
  }
  const row = new Row()
  const renderers = new Registry()
  const testers = new Registry()
  const release = renderers.register(Row, new Label())
  testers.register(Row, new Interval())
  assert.equal(renderers.resolve(row).render('line ', row), 'line 2')
  release()
  assert.deepEqual(testers.resolve(row).test(2, row), { row, offset: 2 })
  assert.equal(testers.resolve(row).test(5, row), null)
})

test('two backends render one scene with different contexts and independent lifetimes', () => {
  class Shape extends SceneNode {}
  class Label extends Renderer {
    render(context, node) { context.write(node.id) }
  }
  class Command extends Renderer {
    render(queue, node) { queue.push(['draw', node.id]) }
  }
  const scene = new Scene(new SceneNode('root'))
  const shape = new Shape('circle')
  scene.add(shape)
  const labels = new Registry()
  const commands = new Registry()
  labels.registerDefault(Shape, new Label())
  commands.registerDefault(Shape, new Command())
  const output = []
  const queue = []
  for (const node of traverse(scene.root)) {
    labels.resolve(node)?.render({ write: text => output.push(text) }, node)
    commands.resolve(node)?.render(queue, node)
  }
  assert.deepEqual(output, ['circle'])
  assert.deepEqual(queue, [['draw', 'circle']])
  labels.clear()
  scene.dispose()
  assert.ok(commands.resolve(shape) instanceof Command)
})
