import test from 'node:test'
import assert from 'node:assert/strict'
import { applyColorChange, parseColorChange, Color, contrastRatio, relativeLuminance, mixColors } from 'palka/color'

test('hex and CSS alpha survive parsing and invalid digits are rejected', () => {
  assert.deepEqual(new Color('#1234').toArray(), [17, 34, 51, 68 / 255])
  assert.equal(new Color('rgb(1 2 3 / 25%)').toRgbaString(), 'rgba(1, 2, 3, 0.25)')
  assert.throws(() => new Color('#12xz'))
  assert.equal(new Color(-1, 300, NaN, 2).toRgbaString(), 'rgba(0, 255, 0, 1)')
})

test('HSL hue wraps and changing opacity preserves the source', () => {
  const blue = Color.fromHsl(-120, 1, 0.5)
  assert.equal(blue.toHexString(), '#0000ff')
  assert.equal(blue.opacify(0.5).alpha, 0.5)
  assert.equal(blue.alpha, 1)
})

test('black and white span the luminance and contrast ranges', () => {
  const black = new Color('#000'), white = new Color('#fff')
  assert.equal(relativeLuminance(white), 1)
  assert.equal(contrastRatio(black, white), 21)
  assert.equal(mixColors(black, white, 0.5).toHexString(), '#808080')
})

test('color edits preserve untouched channels and never mutate originals', () => {
  const start = new Color('#abc').opacify(.3)
  for (const text of ['#f00', 'FF0000', 'rgb(255 0 0)']) {
    assert.deepEqual(applyColorChange(start, parseColorChange(text)).toArray(), [255, 0, 0, .3])
  }
  for (const text of ['f008', '#ff000088', 'rgba(255,0,0,0.5)', 'rgb(255 0 0 / 100%)']) {
    assert.equal(parseColorChange(text).type, 'set')
  }
  assert.equal(applyColorChange(start, parseColorChange('#f000')).alpha, 0)
  assert.deepEqual(applyColorChange(start, { type: 'alpha', alpha: 0 }).toArray(), [170,187,204,0])
  assert.equal(start.alpha, .3)
  for (const text of ['#12', 'rgb(300 0 0)', 'rgba(1,2,3,2)', 'bad-value', '']) assert.equal(parseColorChange(text), null)
})
