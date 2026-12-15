import test from 'node:test'
import assert from 'node:assert/strict'
import { PanelLayout, PanelRegistry, resolvePlacement } from 'palka/layout'
import { Rectangle } from 'palka/geometry'

const bounds = new Rectangle(0, 0, 1440, 900)
const properties = { placement: { right: 12, top: 100, bottom: 50, width: 300 }, minWidth: 260 }
const layers = { placement: { left: '10%', top: 56, width: 280, height: '45%' } }
const centered = { placement: { centerX: 0, centerY: -10, width: 560, height: 300 } }
const roundTrip = data => JSON.parse(JSON.stringify(data))

test('resolve anchored, stretched and centered placements relative to the container', () => {
  const box = options => resolvePlacement({ bounds, ...options }).to_xywh
  assert.deepEqual(box(properties), [1128, 100, 300, 750])
  assert.deepEqual(box(layers), [144, 56, 280, 405])
  assert.deepEqual(box(centered), [440, 290, 560, 300])
  assert.deepEqual(box({ ...centered, bounds: new Rectangle(60, 20, 200, 150) }), [60, 20, 200, 150])
  assert.deepEqual(box({ placement: { left: '25%', right: 40, bottom: '10%', height: 40 },
    bounds: new Rectangle(-100, 40, 800, 600) }), [100, 540, 560, 40])
  assert.deepEqual(box({ ...properties, maxWidth: 280, maxHeight: 200 }), [1148, 100, 280, 200])
  assert.deepEqual(box({ ...properties, bounds: Rectangle.ZERO }), [0, 0, 0, 0])
})

test('placement rejects ambiguous anchors and invalid lengths', () => {
  for (const patch of [{ left: 0 }, { centerX: 0 }, { width: -1 }, { top: '100px' }, { right: NaN },
    { top: undefined }, { width: 'calc(100% - 12px)' }, { height: '5%' }]) {
    assert.throws(() => resolvePlacement({ bounds, placement: { ...properties.placement, ...patch } }))
  }
  assert.throws(() => resolvePlacement({ bounds, ...properties, maxWidth: 120 }))
})

test('responsive defaults and preferred geometry survive a temporary smaller window', () => {
  const layout = new PanelLayout(bounds)
  layout.register('properties', properties)
  const events = []
  layout.watch('change', e => events.push(e))
  layout.setRect('properties', layout.get('properties').rect)
  assert.deepEqual(events, [])
  layout.setPlacement('properties', { left: '79%', top: 80, width: '20%', height: 400 })
  const saved = layout.snapshot()
  const original = layout.get('properties').rect
  layout.resize(new Rectangle(0, 0, 800, 600))
  assert.deepEqual(layout.get('properties').rect.to_xywh, [540, 80, 260, 400])
  layout.resize(new Rectangle(0, 0, 200, 300))
  assert.deepEqual(layout.get('properties').rect.to_xywh, [0, 0, 200, 300])
  layout.resize(bounds)
  assert.deepEqual(layout.get('properties').rect, original)
  assert.deepEqual(layout.snapshot(), saved)
  assert.deepEqual(events.map(e => e.persist), [true, false, false, false])
  layout.setRect('properties', new Rectangle(50, 20, 300, 400))
  assert.deepEqual(layout.get('properties').rect.to_xywh, [50, 20, 300, 400])
  layout.reset('properties')
  assert.deepEqual(layout.get('properties').rect.to_xywh, [1128, 100, 300, 750])
})

test('stable panel state, ordered raising and single notification for show', () => {
  const layout = new PanelLayout(bounds)
  const first = layout.register('first', layers)
  layout.register('second', properties)
  layout.register('third', centered)
  const events = []
  layout.watch('change', event => events.push(event))
  const state = layout.get('first')
  const order = layout.order
  first.show()
  layout.bringToFront('third')
  layout.resize(bounds)
  layout.toggle('unknown')
  assert.equal(order, layout.order)
  assert.deepEqual(events, [])
  const rect = layout.get('second').rect
  layout.bringToFront('second')
  assert.equal(layout.get('second').rect, rect)
  assert.equal(layout.get('first'), state)
  assert.deepEqual(layout.order, ['first', 'third', 'second'])
  first.hide()
  assert.deepEqual(layout.order, ['first', 'third', 'second'])
  first.show()
  assert.deepEqual(layout.order, ['third', 'second', 'first'])
  assert.deepEqual(events.map(e => e.reason), ['order', 'visibility', 'visibility'])
  assert.equal(layout.get('first').order, 2)
  assert.throws(() => { layout.get('first').rect.width = 100 })
  assert.throws(() => layout.order.reverse())
  layout.reset()
  assert.deepEqual(layout.order, ['first', 'second', 'third'])
  assert.deepEqual(Object.keys(layout.snapshot().panels), [])
})

test('separate workspaces can share definitions and use the registry independently', () => {
  const def = roundTrip(layers)
  const a = new PanelLayout(bounds), b = new PanelLayout(bounds)
  const registry = new PanelRegistry()
  registry.register('layers', a.register('layers', def))
  b.register('layers', def)
  def.placement.left = 0
  registry.hide('layers')
  assert.equal(a.visible('layers'), false)
  assert.equal(b.visible('layers'), true)
  b.resize(new Rectangle(0, 0, 1000, 800))
  assert.equal(b.get('layers').rect.left, 100)
  assert.equal(a.get('layers').rect.left, 144)
})

test('restore applies one coherent update without persistence and retains absent plugins', () => {
  const layout = new PanelLayout(bounds)
  layout.register('layers', layers)
  layout.register('properties', properties)
  const updates = []
  layout.watch('change', e => updates.push([e.reason, e.persist, layout.order, layout.visible('layers')]))
  const data = { version: 1, order: ['plugin', 'properties', 'plugin', 'layers'], panels: {
    layers: { visible: false }, plugin: { placement: { left: 12, top: 20, width: 200, height: 120 } }
  } }
  assert.equal(layout.restore(data), true)
  assert.equal(layout.restore(data), true)
  assert.deepEqual(updates, [['restore', false, ['properties', 'layers'], false]])
  assert.equal(layout.get('plugin'), undefined)
  data.panels.plugin.placement.width = 42
  const saved = roundTrip(layout.snapshot())
  assert.equal(saved.panels.plugin.placement.width, 200)
  const other = new PanelLayout(bounds)
  assert.ok(other.restore(saved))
  saved.panels.plugin.placement.width = 7
  other.register('new', centered)
  other.register('layers', layers)
  const handle = other.register('plugin', properties)
  assert.equal(other.get('plugin').rect.width, 260)
  assert.deepEqual(other.order, ['plugin', 'layers', 'new'])
  handle.hide()
  handle.release()
  assert.throws(() => other.register('layers', layers))
  other.register('plugin', layers)
  handle.release()
  handle.show()
  assert.equal(other.visible('plugin'), false)
  assert.equal(other.get('plugin').rect.width, 200)
  other.reset()
  assert.deepEqual(other.order, ['new', 'layers', 'plugin'])
  assert.equal(other.visible('plugin'), true)
})

test('invalid snapshots never partially overwrite an active workspace', () => {
  const layout = new PanelLayout(bounds)
  layout.register('layers', layers)
  layout.hide('layers')
  const stable = layout.get('layers')
  const before = layout.snapshot()
  for (const bad of [null, {}, { ...before, version: 2 }, { ...before, order: ['a', null] },
    { ...before, panels: { layers: { visible: true }, plugin: { visible: 1 } } },
    { ...before, panels: { layers: { placement: { ...layers.placement, width: Infinity } } } },
    { ...before, panels: { layers: { placement: { ...layers.placement, right: 30 } } } }]) {
    assert.equal(layout.restore(bad), false)
    assert.equal(layout.get('layers'), stable)
    assert.deepEqual(layout.snapshot(), before)
  }
})

test('validate percentages even before the first measurement and reject invalid registrations', () => {
  const layout = new PanelLayout()
  const placement = { ...layers.placement, width: '-10%' }
  assert.equal(layout.restore({ version: 1, order: [], panels: { layers: { placement } } }), false)
  assert.throws(() => layout.register('layers', { placement }))
  assert.equal(layout.get('layers'), undefined)
  layout.register('layers', layers)
  layout.resize(bounds)
  assert.deepEqual(layout.get('layers').rect.to_xywh, [144, 56, 280, 405])
})

test('commit uses container coordinates, reset preserves stack and ignores redundant writes', () => {
  const layout = new PanelLayout(new Rectangle(200, 30, 800, 600))
  layout.register('layers', layers)
  layout.register('inspector', properties)
  layout.bringToFront('layers')
  const events = []
  layout.watch('change', e => events.push(e))
  const moved = new Rectangle(250, 90, 300, 240)
  layout.setRect('layers', moved)
  layout.setRect('layers', moved)
  assert.deepEqual(layout.snapshot().panels.layers.placement, { left: 50, top: 60, width: 300, height: 240 })
  assert.equal(events.length, 1)
  layout.reset('layers')
  assert.equal(layout.get('layers').rect.x, 280)
  assert.deepEqual(layout.order, ['inspector', 'layers'])
  assert.deepEqual(events[1].ids, ['layers'])
  layout.reset()
  layout.reset()
  assert.equal(events.length, 3)
})

test('resize updates defaults atomically without overwriting user placements', () => {
  const layout = new PanelLayout(bounds)
  const handle = layout.register('settings', centered)
  layout.register('layers', layers)
  const updates = []
  layout.watch('change', event => updates.push(event))
  const next = new Rectangle(0, 0, 800, 600)
  const settings = { centerX: 40, top: 112, width: 320, height: '55%' }
  assert.throws(() => layout.resize(next, { settings, layers: { left: 10 } }))
  assert.equal(layout.get('settings').rect.top, 290)
  layout.resize(next, { settings })
  layout.resize(next, { settings })
  assert.equal(updates.length, 1)
  assert.equal(updates[0].persist, false)
  assert.equal(layout.get('settings').rect.top, 112)
  layout.setRect('settings', new Rectangle(10, 15, 320, 300))
  layout.resize(bounds, { settings: { ...settings, top: 148 } })
  assert.equal(layout.get('settings').rect.top, 15)
  handle.reset()
  assert.equal(layout.get('settings').rect.top, 148)
})
