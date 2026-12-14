import test from 'node:test'
import assert from 'node:assert/strict'
import { CanvasPipeline, forEachLocal } from 'palka/canvas-pipeline'
import { RenderPipeline } from 'palka/rendering'

class Shape {
  constructor(tx, ...children) {
    this.localMatrix = { a: 2, b: 0, c: 0, d: 3, tx, ty: 7 }
    this.children = children
  }
}

function surface(log) {
  const stack = []
  return {
    globalAlpha: 0.8,
    save() { stack.push(this.globalAlpha) },
    transform(...args) { log.push([this.globalAlpha, ...args]) },
    restore() { this.globalAlpha = stack.pop() }
  }
}

test('filters before transforming and scopes inherited opacity to each subtree', () => {
  const log = []
  const ctx = surface(log)
  const hidden = new Shape(4, new Shape(5))
  const pipeline = new CanvasPipeline({ opacity: () => 0.5, visible: (_, node) => node !== hidden })
  assert.ok(pipeline instanceof RenderPipeline)
  pipeline.render({ ctx }, new Shape(1, new Shape(2), hidden, new Shape(3)))
  assert.deepEqual(log, [[0.4, 2, 0, 0, 3, 1, 7], [0.2, 2, 0, 0, 3, 2, 7], [0.2, 2, 0, 0, 3, 3, 7]])
  assert.equal(ctx.globalAlpha, 0.8)
})

test('restores nested state on failure and leaves direct dispatch untransformed', () => {
  const log = []
  const ctx = surface(log)
  const pipeline = new CanvasPipeline()
  const child = new Shape(2)
  pipeline.register(Shape, { render({ ctx }, node) {
    if (node === child) throw new Error('paint')
    ctx.globalAlpha = 0.3
  } })
  assert.throws(() => pipeline.render({ ctx }, new Shape(1, child)), /paint/)
  assert.equal(ctx.globalAlpha, 0.8)
  assert.throws(() => pipeline.draw({ ctx }, child), /paint/)
  assert.equal(log.length, 2)
})

test('identity batches inherit parent state, isolate exceptions and respect transforms and opacity', () => {
  const log = [], ctx = surface(log)
  const leaf = () => Object.assign(new Shape(0), { localMatrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 } })
  const parent = new Shape(8, leaf(), leaf(), new Shape(9), leaf(), leaf())
  const calls = []
  const handler = {
    canBatch: () => true,
    render({ ctx }) { calls.push(ctx.globalAlpha) },
    renderBatch({ ctx }, nodes) { calls.push([ctx.globalAlpha, nodes.length]); ctx.globalAlpha = 0 }
  }
  const pipeline = new CanvasPipeline()
  pipeline.register(Shape, handler)
  pipeline.render({ ctx }, parent)
  assert.deepEqual(calls, [0.8, [0.8, 2], 0.8, [0.8, 2]])
  assert.deepEqual(log.map(entry => entry[5]), [8, 9])
  assert.equal(ctx.globalAlpha, 0.8)
  const faded = new CanvasPipeline({ opacity: () => 0.5 })
  faded.register(Shape, handler)
  calls.length = 0
  faded.renderSiblings({ ctx }, [leaf(), leaf()])
  assert.deepEqual(calls, [0.4, 0.4])
  handler.renderBatch = ({ ctx }) => { ctx.globalAlpha = 0; throw Error('failed batch') }
  assert.throws(() => pipeline.renderSiblings({ ctx }, [leaf(), leaf()]), /failed batch/)
  assert.equal(ctx.globalAlpha, 0.8)
})

test('local batches apply each affine matrix once and restore shared styles after errors', () => {
  const log = [], ctx = surface(log)
  const pipeline = new CanvasPipeline()
  const a = new Shape(2), b = new Shape(4)
  b.localMatrix = { a: 0, b: -1, c: 2, d: 0, tx: 4, ty: -3 }
  const handler = {
    batchTransforms: 'local',
    canBatch: () => true,
    render() { assert.fail('expected a batch') },
    renderBatch({ ctx }, nodes) {
      ctx.globalAlpha = 0.6
      forEachLocal(ctx, nodes, node => {
        assert.equal(ctx.globalAlpha, 0.6)
        ctx.globalAlpha = 0.2
        if (node === b) throw Error('local draw')
      })
    }
  }
  pipeline.register(Shape, handler)
  assert.throws(() => pipeline.renderSiblings({ ctx }, [a, b]), /local draw/)
  assert.deepEqual(log, [[0.6, 2, 0, 0, 3, 2, 7], [0.6, 0, -1, 2, 0, 4, -3]])
  assert.equal(ctx.globalAlpha, 0.8)
})
