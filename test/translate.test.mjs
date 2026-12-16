import test from 'node:test'
import assert from 'node:assert/strict'
import { Point } from 'palka/geometry'
import { InteractionController } from 'palka/interaction'
import { TranslateInteraction } from 'palka/transform'

test('translation gates preparation in screen pixels and replays total deltas with live modifiers', () => {
  const calls = []
  const start = new Point(10, 5)
  const drag = new InteractionController()
  const move = new TranslateInteraction({
    start,
    screenDistance: delta => delta.length() * 2,
    beforeFirstApply: () => calls.push('prepare'),
    constrain(delta, { shift }) {
      calls.push('constrain')
      return shift ? new Point(delta.x, 0) : delta
    },
    snap(delta, { alt }) {
      calls.push('snap')
      return alt ? delta : delta.add(new Point(1, 0))
    },
    apply: delta => calls.push(delta.to_xy),
    commit: () => calls.push('commit'),
    cancel: () => calls.push('cancel')
  })
  start.x = 0
  drag.begin(move)
  drag.update({ pointer: new Point(11.5, 5) })
  assert.equal(move.dragging, false)
  assert.deepEqual(calls, [])
  const pointer = new Point(14, 8)
  drag.update({ pointer, shift:true })
  drag.update({ pointer, alt:true })
  drag.update({ pointer:new Point(10, 5), alt:true })
  assert.equal(move.dragging, true)
  drag.commit()
  assert.equal(move.dragging, false)
  assert.deepEqual(calls, ['prepare', 'constrain', 'snap', [5,0],
    'constrain', 'snap', [4,3], 'constrain', 'snap', [0,0], 'commit'])
  drag.begin(move)
  drag.update({ pointer:new Point(11, 5) })
  drag.cancel()
  assert.deepEqual(calls.slice(-2), ['commit','cancel'])
})

test('camera motion cannot start a stationary press but can continue a drag', () => {
  const drag = new InteractionController()
  const values = []
  drag.begin(new TranslateInteraction({
    start:Point.zero(),
    screenDistance: (_, input) => input.pixels,
    apply: delta => values.push(delta.x),
    commit() {}, cancel() {}
  }))
  for (const [pixels,x] of [[0,20], [3,23], [4,24], [4,42], [0,18]]) {
    drag.update({ pointer:new Point(x, 0), pixels })
  }
  drag.commit()
  assert.deepEqual(values, [24,42,18])
})

test('invalid thresholds fail early and interrupted preparation or snapping cannot apply a stale preview', () => {
  for (const threshold of [-1, NaN, Infinity]) {
    assert.throws(() => new TranslateInteraction({ start:Point.zero(), threshold }), RangeError)
  }
  for (const stage of ['beforeFirstApply', 'constrain', 'snap']) {
    const drag = new InteractionController()
    const calls = []
    const move = new TranslateInteraction({
      start:Point.zero(), threshold:0,
      [stage]() { drag.cancel() },
      apply() { calls.push('apply') },
      commit() {}, cancel() { calls.push('cancel') }, dispose() { calls.push('dispose') }
    })
    drag.begin(move)
    drag.update({ pointer:new Point(1, 0) })
    assert.deepEqual(calls, ['cancel','dispose'])
    assert.equal(move.dragging, false)
  }
})

test('a failed snap cancels the prepared edit and releases its resources', () => {
  const calls = []
  const drag = new InteractionController()
  drag.begin(new TranslateInteraction({
    start:Point.zero(),
    beforeFirstApply() { calls.push('copy') },
    snap() { throw new Error('snap failed') },
    apply() { calls.push('apply') },
    commit() {}, cancel() { calls.push('undo copy') }, dispose() { calls.push('dispose') }
  }))
  assert.throws(() => drag.update({ pointer:new Point(4, 0) }), /snap failed/)
  assert.deepEqual(calls, ['copy','undo copy','dispose'])
})
