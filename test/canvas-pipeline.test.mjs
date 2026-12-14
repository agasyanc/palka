import test from 'node:test'
import assert from 'node:assert/strict'
import { CanvasPipeline } from 'palka/canvas-pipeline'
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
