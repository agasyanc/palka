import test from 'node:test'
import assert from 'node:assert/strict'
import { DomInput, makeInputEvent } from 'palka/dom'

function setup(options) {
  const view = new EventTarget()
  const captured = new Set()
  const surface = Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: view },
    getBoundingClientRect: () => ({ left: 20, top: 10 }),
    setPointerCapture: id => captured.add(id),
    hasPointerCapture: id => captured.has(id),
    releasePointerCapture: id => captured.delete(id)
  })
  const input = new DomInput(surface, options)
  const send = (type, props = {}, target = surface) => {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1, clientX: 30, clientY: 40, button: 0, buttons: 1, ...props
    })
    target.dispatchEvent(event)
    return event
  }
  return { view, surface, input, captured, send }
}

test('mapping preserves logical pixels, world coordinates, device data and typed targets', () => {
  const { surface } = setup({})
  const e = { clientX: 25, clientY: 18, pointerId: 7, pressure: 0, pointerType: 'pen', shiftKey: true }
  const input = makeInputEvent('pointerdown', e, surface, {
    toWorld: (x, y) => ({ x: x * 2, y: y * 3 }), resolveTarget: () => 'layer'
  })
  assert.deepEqual([input.screenX, input.screenY, input.worldX, input.worldY], [5, 8, 10, 24])
  assert.deepEqual([input.target, input.pressure, input.pointerType, input.modifiers.shift], ['layer', 0, 'pen', true])
  assert.equal('raw' in input, false)
  const key = makeInputEvent('keydown', { key: 'a', repeat: true }, {})
  assert.equal(key.repeat, true)
  assert.equal(key.worldX, 0)
})

test('filters before capture and ends only the accepted pointer, including outside release', () => {
  const calls = []
  const { input, view, captured, send } = setup({
    dragThreshold: 3, accept: i => i.button === 0,
    pointerdown: i => calls.push(i.type), pointerstartdrag: i => calls.push(i.type),
    pointerdrag: i => calls.push(i.type), pointerup: i => calls.push(i.type)
  })
  input.attach()
  input.attach()
  send('pointerdown', { button: 2 })
  assert.equal(captured.size, 0)
  send('pointerdown')
  assert.ok(captured.has(1))
  send('pointermove', { clientX: 32 })
  send('pointermove', { pointerId: 2, clientX: 50 })
  send('pointercancel', { pointerId: 2 }, view)
  send('pointermove', { clientX: 34 })
  send('pointermove', { clientX: 36 })
  send('pointerup', {}, view)
  send('pointerup')
  assert.deepEqual(calls, ['pointerdown', 'pointerstartdrag', 'pointerdrag', 'pointerdrag', 'pointerup'])
  assert.equal(captured.size, 0)
})

test('cancel during drag start suppresses drag and abort detaches until reattached', () => {
  const calls = []
  const { input, send, captured, view } = setup({
    pointerstartdrag: () => input.cancel(), pointerdrag: () => calls.push('drag'),
    pointercancel: reason => calls.push(reason)
  })
  const controller = new AbortController()
  input.attach(controller.signal)
  send('pointerdown')
  send('pointermove', { clientX: 44 })
  send('pointerdown')
  controller.abort()
  send('pointerdown')
  assert.equal(captured.size, 0)
  input.attach()
  send('pointerdown')
  view.dispatchEvent(new Event('blur'))
  send('pointerdown')
  send('pointercancel')
  input.dispose()
  input.dispose()
  assert.deepEqual(calls, ['manual', 'dispose', 'blur', 'pointercancel'])
})

test('hover-only listeners do not capture or suppress scrolling', () => {
  const events = []
  const { input, send, captured } = setup({
    pointermove: i => events.push(i.worldX), wheel: i => events.push(i.deltaY)
  })
  input.attach()
  send('pointerdown')
  send('pointermove')
  assert.equal(send('wheel', { deltaX: 0, deltaY: 3 }).defaultPrevented, false)
  assert.equal(captured.size, 0)
  assert.deepEqual(events, [10, 3])
})

test('a consumed click can be tracked without requesting capture', () => {
  const calls = []
  const { input, send, captured, view } = setup({
    capture: () => false,
    pointerdown: i => calls.push(i.type), pointerup: i => calls.push(i.type)
  })
  input.attach()
  send('pointerdown')
  assert.equal(input.pointer.active, true)
  assert.equal(captured.size, 0)
  send('pointerup', {}, view)
  assert.deepEqual(calls, ['pointerdown', 'pointerup'])
  assert.equal(input.pointer.active, false)
})
