import test from 'node:test'
import assert from 'node:assert/strict'
import { PanelRegistry, availableArea, dockHeight } from 'palka/layout'

test('panels own their state and can change outside the registry', () => {
  const panels = new PanelRegistry()
  const panel = { visible: false, toggle() { this.visible = !this.visible } }
  panels.register('layers', panel)
  panels.show('layers')
  panels.show('layers')
  assert.equal(panel.visible, true)
  panel.toggle()
  panels.hide('layers')
  assert.equal(panel.visible, false)
  panels.toggle('layers')
  panels.clear()
  panels.toggle('layers')
  assert.equal(panel.visible, true)
  assert.equal(panels.get('layers'), undefined)
})

test('release belongs to a registration even when remounting the same panel', () => {
  const panels = new PanelRegistry()
  const panel = { visible: true, toggle() {} }
  const old = panels.register('layers', panel)
  const release = panels.register('layers', panel)
  old()
  assert.equal(panels.get('layers'), panel)
  release()
  release()
  assert.equal(panels.get('layers'), undefined)
})

const frame = Object.freeze({ left: 20, top: 10, width: 800, height: 600 })
const reserve = (edge, left, top, width, height) => ({ edge, rect: { left, top, width, height } })

test('four sides, gaps and overlapping strips use the original frame and local offsets', () => {
  const panels = [
    reserve('left', 30, 20, 100, 300), reserve('left', 50, 20, 120, 200),
    reserve('right', 620, 0, 250, 40), reserve('top', 20, 0, 800, 70),
    reserve('bottom', 20, 510, 800, 100)
  ]
  const expected = { left: 170, top: 70, width: 450, height: 440 }
  assert.deepEqual(availableArea(frame, panels), expected)
  assert.deepEqual(availableArea(frame, panels.reverse()), expected)
})

test('empty and offscreen panels reserve nothing, conflicts never produce negative sizes', () => {
  assert.deepEqual(availableArea(frame, [
    reserve('left', 30, 610, 100, 40), reserve('top', 0, 100, 20, 60),
    reserve('right', 100, 100, 0, 100), reserve('bottom', 100, 200, 300, 0)
  ]), frame)
  assert.deepEqual(availableArea(frame, [
    reserve('left', 0, 0, 600, 300), reserve('right', 500, 10, 400, 600),
    reserve('top', 20, 0, 800, 1000)
  ]), { left: 600, top: 610, width: 0, height: 0 })
})

test('docks reserve space only for overlapping central controls and corner tools', () => {
  const corner = {rect: {top: 500, left: 0, width: 30, height: 30}}
  const center = {central: true, rect: {top: 400, left: 210, width: 300, height: 100}}
  assert.equal(dockHeight(10, 600, 200, 520, [center, corner], 4), 482)
  assert.equal(dockHeight(10, 600, 210, 520, [center, corner], 4), 382)
})
