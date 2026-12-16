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

test('a default survives replacement and release at the same prototype', () => {
  const registry = new Registry()
  const button = new Button()
  const fallback = new Renderer(), custom = new Renderer()
  registry.register(Shape, new Renderer())
  registry.registerDefault(Card, fallback)
  assert.equal(registry.resolve(button), fallback)
  const release = registry.register(Card, custom)
  assert.equal(registry.resolve(button), custom)
  release()
  assert.equal(registry.resolve(button), fallback)
  registry.register(Card, custom)
  registry.unregister(Card)
  assert.equal(registry.resolve(button), fallback)
  registry.clear()
  assert.equal(registry.resolve(button), undefined)
})

test('changing a default under an override reveals the latest default on release', () => {
  const registry = new Registry()
  const node = new Button()
  const override = new Renderer(), latest = new Renderer()
  const release = registry.register(Card, override)
  registry.registerDefault(Card, new Renderer())
  registry.registerDefault(Card, latest)
  assert.equal(registry.resolve(node), override)
  release()
  assert.equal(registry.resolve(node), latest)
  assert.equal(registry.unregister(Card), false)
  assert.equal(registry.resolve(node), latest)
})

test('removing the last override resumes inheritance and stale releases stay harmless', () => {
  const registry = new Registry()
  const node = new Button()
  const parent = new Renderer(), custom = new Renderer()
  registry.registerDefault(Shape, parent)
  const old = registry.register(Card, custom)
  assert.equal(registry.unregister(Card), true)
  assert.equal(registry.unregister(Card), false)
  assert.equal(registry.resolve(node), parent)
  const release = registry.register(Card, custom)
  old()
  assert.equal(registry.resolve(node), custom)
  registry.clear()
  assert.equal(registry.resolve(node), undefined)
  registry.register(Card, custom)
  release()
  assert.equal(registry.resolve(node), custom)
  assert.equal(registry.resolve(Object.create(null)), undefined)
})
