import { History, Transaction } from 'palka/history'
import { InteractionController } from 'palka/interaction'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Properties, Property, PropertyBinding, ValueType } from 'palka/properties'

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

test('live readings preserve null and undefined, use custom equality and stop at the first difference', () => {
  let reads = 0
  const label = new Property('label', new ValueType('label', (a, b) => a?.id === b?.id), t => {
    reads++
    return t.label
  })
  const targets = []
  const field = new PropertyBinding(label, () => targets)
  assert.deepEqual(field.read(), { state: 'empty' })
  targets.push({})
  assert.deepEqual(field.read(), { state: 'uniform', value: undefined })
  targets[0].label = null
  assert.deepEqual(field.read(), { state: 'uniform', value: null })
  targets[0].label = { id: 2 }
  targets.push({ label: { id: 2 } })
  assert.deepEqual(field.read(), { state: 'uniform', value: { id: 2 } })
  targets[1].label.id = 3
  targets.push({})
  reads = 0
  assert.deepEqual(field.read(), { state: 'mixed' })
  assert.equal(reads, 2)
  assert.equal(field.editable(), false)
  assert.equal(field.createEdit(), null)
})

test('edits check permissions again and pin unique targets while reads follow selection', () => {
  const prop = new Property('x', new ValueType('number'), t => t.x)
  const a = { x: 2 }, b = { x: 3 }, c = { x: 4 }
  const selection = []
  let edits = 0
  const field = new PropertyBinding(prop, () => selection, {
    canEdit: targets => targets.every(t => !t.locked),
    edit(targets) {
      edits++
      assert.deepEqual(targets, [a, b])
      const starts = targets.map(prop.get)
      return {
        update: delta => targets.forEach((t, i) => { t.x = starts[i] + delta }),
        cancel() { this.update(0) },
        commit() {}
      }
    }
  })
  assert.equal(field.createEdit(), null)
  selection.push(a, b, a)
  assert.equal(field.editable(), true)
  b.locked = true
  assert.equal(field.createEdit(), null)
  assert.equal(edits, 0)
  b.locked = false
  const controller = new InteractionController()
  controller.begin(field.createEdit())
  selection.splice(0, 3, c)
  controller.update(1)
  controller.update(5)
  assert.deepEqual([a.x, b.x, c.x], [7, 8, 4])
  assert.deepEqual(field.read(), { state: 'uniform', value: 4 })
  controller.cancel()
  assert.deepEqual([a.x, b.x, c.x], [2, 3, 4])
  assert.equal(edits, 1)
})

test('one transaction per edit, including rollback when a later target fails', () => {
  const targets = [2, 4].map(x => ({
    x, captureSnapshot() { return this.x }, applySnapshot(value) { this.x = value }
  }))
  const history = new History()
  const controller = new InteractionController()
  const x = new Property('x', new ValueType('number'), item => item.x)
  const field = new PropertyBinding(x, () => targets, {
    edit(items) {
      const tx = new Transaction()
      return {
        begin() { tx.begin(items) },
        update(factor) {
          for (const item of items) {
            const next = tx.initialSnapshot(item) * factor
            if (next > 10) throw new RangeError('Outside range')
            item.x = next
          }
        },
        commit() { tx.commit(history) },
        cancel() { tx.cancel() }
      }
    }
  })
  controller.begin(field.createEdit())
  assert.throws(() => controller.update(3), RangeError)
  assert.equal(controller.active, false)
  assert.deepEqual(targets.map(x.get), [2, 4])
  assert.equal(history.canUndo, false)
  controller.begin(field.createEdit())
  controller.update(1)
  controller.commit()
  assert.equal(history.canUndo, false)
  controller.begin(field.createEdit())
  controller.update(0)
  assert.deepEqual(field.read(), { state: 'uniform', value: 0 })
  controller.update(2)
  assert.equal(history.canUndo, false)
  controller.commit()
  history.undo()
  assert.deepEqual(targets.map(x.get), [2, 4])
  assert.equal(history.canUndo, false)
  history.redo()
  assert.deepEqual(targets.map(x.get), [4, 8])
})

test('standard types are stable and custom types support both comparator signatures', () => {
  for (const id of ['number','string','boolean']) {
    assert.equal(ValueType[id].id, id)
    assert.ok(ValueType[id] instanceof ValueType)
    assert.ok(Object.isFrozen(ValueType[id]))
    assert.equal(ValueType[id].equals, Object.is)
  }
  assert.equal(ValueType.number.mix(10, 30, .25), 15)
  assert.equal(ValueType.number.mix(10, 30, 1.5), 40)
  assert.equal(ValueType.number.mix(-1e308, 1e308, .5), 0)
  const equals = (a,b) => a.x === b.x
  const mix = (a,b,t) => ({x: a.x + (b.x-a.x)*t})
  const point = new ValueType('point', {equals, mix})
  const legacy = new ValueType('point', equals)
  assert.ok(point.equals({x:1}, {x:1}))
  assert.equal(legacy.equals, point.equals)
  assert.equal(legacy.mix, undefined)
  assert.deepEqual(point.mix({x:1}, {x:3}, .5), {x:2})
})
