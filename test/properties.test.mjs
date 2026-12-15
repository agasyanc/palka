import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Properties, Property, ValueType } from 'palka/properties'

test('one descriptor reads live values from plain objects without caching', () => {
  const values = new Properties()
  const number = new ValueType('number')
  const height = values.define('height', number, p => p.width * p.ratio)
  const pen = { width: 10, ratio: 0.5 }
  assert.equal(height.get(pen), 5)
  pen.width = 20
  assert.equal(values.get('height').get(pen), 10)
  assert.equal(height.get({ width: 3, ratio: 0 }), 0)
  assert.equal(values.get('missing'), undefined)
  assert.equal(number.equals(0, false), false)
})

test('custom equality and standalone descriptions work without a schema', () => {
  const point = new ValueType('point', (a, b) => a.x === b.x && a.y === b.y)
  const origin = new Property('origin', point, item => item.origin)
  assert.ok(origin.type.equals(origin.get({ origin: { x: 1, y: 2 } }), { x: 1, y: 2 }))
  assert.ok(!point.equals({ x: 1, y: 2 }, { x: 1, y: 3 }))
})

test('document schemas share inherited descriptors and isolate dynamic axes', () => {
  const base = new Properties()
  const visible = base.define('visible', new ValueType('boolean'), item => item.visible)
  const text = new Properties(base)
  const number = new ValueType('number')
  for (const tag of ['wght', 'wdth']) text.define(tag, number, item => item.axes[tag])
  assert.deepEqual([...text].map(p => p.id), ['visible', 'wght', 'wdth'])
  assert.deepEqual([...base], [visible])
  assert.equal(text.get('visible'), visible)
  assert.equal(text.get('wdth').get({ axes: { wdth: 75 } }), 75)
  assert.throws(() => text.define('visible', number, () => 1), /Duplicate/)
  assert.equal(text.get('visible'), visible)
  assert.throws(() => new ValueType(' '), /non-empty/)
  assert.throws(() => base.define('', number, () => 1), /non-empty/)
})
