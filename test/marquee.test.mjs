import test from 'node:test'
import assert from 'node:assert/strict'
import { InteractionController } from 'palka/interaction'
import { Point } from 'palka/geometry'
import { Selection, MarqueeInteraction } from 'palka/selection'

const p = (x,y) => new Point(x,y)

test('reverse drag, shrinking, live modifiers, selection identity and cancellation', () => {
  const selection = new Selection()
  const a = {}, b = {}, c = {}
  selection.select(a)
  const controller = new InteractionController()
  const start = p(20,30)
  const box = new MarqueeInteraction({
    start, selection,
    hitTest: (rect, input) => input.alt ? [c] : rect.width > 5 ? [b,c] : [b]
  })
  controller.begin(box)
  start.x = 0
  selection.clear()
  controller.update({ pointer:p(2,1) })
  assert.deepEqual(box.rect.to_xywh,[2,1,18,29])
  assert.equal(selection.isSelected(a),false)
  assert.equal(selection.isSelected(c),true)
  controller.update({ pointer:p(18,10), shift:true })
  assert.equal(selection.items[0],a)
  assert.equal(selection.items[1],b)
  assert.equal(selection.isSelected(c),false)
  const version = selection.revision
  controller.update({ pointer:p(19,12), shift:true })
  assert.equal(selection.revision,version)
  controller.update({ pointer:p(19,12), shift:true, alt:true })
  assert.equal(selection.isSelected(b),false)
  assert.equal(selection.isSelected(c),true)
  controller.cancel()
  assert.equal(box.rect,null)
  assert.equal(selection.items.length,1)
  assert.equal(selection.items[0],a)
})

test('custom ID selection supports subtraction and toggle from a stable snapshot', () => {
  const selection = { items:['a','b'], select(ids) { this.items.splice(0,this.items.length,...ids) } }
  const box = new MarqueeInteraction({
    selection, start:p(0,0), hitTest:() => ['b','c','c'], mode:input => input.mode
  })
  box.begin()
  for (const mode of ['toggle','subtract','add','toggle']) {
    box.update({ pointer:p(4,4), mode })
    assert.deepEqual(selection.items, mode === 'toggle' ? ['a','c'] : mode === 'subtract' ? ['a'] : ['a','b','c'])
  }
  box.commit()
  box.cancel()
  assert.equal(box.dragging,false)
  assert.deepEqual(selection.items,['a','c'])
})

test('AutoPan changes only the world endpoint after crossing a screen threshold', () => {
  const calls = []
  const box = new MarqueeInteraction({
    selection:new Selection(), start:p(100,50), threshold:4,
    screenDistance:(_,input) => input.pixels,
    hitTest(rect) { calls.push(rect.to_xywh); return [] }
  })
  box.begin()
  box.update({pointer:p(110,55), pixels:4})
  assert.equal(box.rect,null)
  for (const [x,pixels] of [[120,6],[150,6],[100,0]]) box.update({pointer:p(x,50),pixels})
  assert.deepEqual(calls,[[100,50,20,0],[100,50,50,0],[100,50,0,0]])
  box.commit()
  assert.equal(box.rect,null)
  assert.throws(() => new MarqueeInteraction({start:p(0,0),threshold:-1}),RangeError)
})

test('a failed or cancelled hit test restores the selection without applying stale hits', () => {
  const drag = new InteractionController()
  for (const fail of [true,false]) {
    const selection = { items:[1], select(ids) { this.items = ids } }
    const box = new MarqueeInteraction({
      start:p(1,1), selection, hitTest() {
        if (fail) throw new Error('test failed')
        drag.cancel()
        return [2]
      }
    })
    drag.begin(box)
    selection.select([])
    const update = () => drag.update({pointer:p(3,3)})
    if (fail) assert.throws(update,/test failed/)
    else update()
    assert.deepEqual(selection.items,[1])
    assert.equal(box.rect,null)
  }
})
