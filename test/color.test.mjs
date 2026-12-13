import test from 'node:test'
import assert from 'node:assert/strict'
import { Color, contrastRatio, relativeLuminance, mixColors } from 'palka/color'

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
