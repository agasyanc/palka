import test from 'node:test'
import assert from 'node:assert/strict'
import { Registry } from 'palka/registry'

class Shape {}
class Card extends Shape {}
class Button extends Card {}
class Renderer {}

test('the nearest registered prototype wins independently in each view', () => {
  const view = new Registry()
  const other = new Registry()
  const node = new Button()
  const fallback = new Renderer()
  const card = new Renderer()
  view.register(Card, card)
  view.register(Shape, fallback)
  assert.equal(view.resolve(node), card)
  assert.equal(other.resolve(node), undefined)
  assert.equal(view.unregister(Card), true)
  assert.equal(view.resolve(node), fallback)
  view.clear()
  assert.equal(view.resolve(node), undefined)
})

test('old subscriptions cannot remove a new registration of the same instance', () => {
  const registry = new Registry()
  const renderer = new Renderer()
  const release = registry.register(Card, renderer)
  const current = registry.register(Card, renderer)
  release()
  assert.equal(registry.resolve(new Card()), renderer)
  current()
  current()
  assert.equal(registry.resolve(new Card()), undefined)
})
