import test from 'node:test'
import assert from 'node:assert/strict'
import { placePopover } from 'palka/ui'

const options = {
  anchor: { x: 120, y: 80, width: 40, height: 20 },
  size: { width: 80, height: 40 },
  boundary: { x: 10, y: 10, width: 300, height: 200 },
  offset: 4
}
test('place relative to rectangles in both writing directions', () => {
  const pos = overrides => placePopover({ ...options, ...overrides })
  assert.equal(pos({}).y, 104)
  assert.equal(pos({ rtl: true }).x, 80)
  assert.equal(pos({ placement: 'top-end', rtl: true }).x, 120)
  assert.equal(pos({ placement: 'top' }).x, 100)
  assert.equal(pos({ placement: 'left-end' }).y, 60)
  assert.equal(pos({ placement: 'right' }).x, 164)
})
test('point menus flip, shift and scroll within a nonzero boundary', () => {
  const result = placePopover({ ...options, anchor: { x: 303, y: 195 }, size: { width: 400, height: 500 } })
  assert.deepEqual(result, { x: 18, y: 18, maxWidth: 284, maxHeight: 173, placement: 'top-start' })
  for (const placement of ['left','right','bottom','top']) {
    const tiny = placePopover({ ...options, placement, boundary: { x: 1, y: 2, width: 4, height: 4 } })
    assert.deepEqual([tiny.x,tiny.y,tiny.maxWidth,tiny.maxHeight], [3,4,0,0])
  }
})
