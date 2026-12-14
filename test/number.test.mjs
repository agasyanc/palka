import test from 'node:test'
import assert from 'node:assert/strict'
import { NumberEdit, applyNumberChange, parseNumberExpression as parse } from 'palka/number'

test('absolute literals and one binary operation', () => {
  for (const [raw, value] of [['50', 50], ['-10', -10], ['=120', 120], ['=-45', -45],
    ['600+10', 610], ['600-10', 590], ['600*1.5', 900], ['600/2', 300], ['1e3+20', 1020],
    [' 1.25e2 ', 125], ['-.25', -.25], ['1e-2*-2', -.02]]) {
    assert.deepEqual(parse(raw), { type: 'set', value }, raw)
  }
})

test('relative edits and optional mixed minus syntax', () => {
  for (const [raw, delta] of [['+15', 15], ['+=20', 20], ['-=10', -10]]) {
    assert.deepEqual(parse(raw), { type: 'add', delta })
  }
  assert.deepEqual(parse('-10', true), { type: 'add', delta: -10 })
  assert.deepEqual(parse('=-10', true), { type: 'set', value: -10 })
  for (const [raw, factor] of [['*2', 2], ['*=1.5', 1.5], ['/2', .5], ['/=4', .25]]) {
    assert.deepEqual(parse(raw), { type: 'multiply', factor })
  }
})

test('refuses incomplete expressions, suffixes, division by zero and non-finite results', () => {
  for (const raw of ['', '   ', 'abc', '120px', '=12junk', '+3foo', '-=5mm', '*2x', '/2x',
    '1e', 'Infinity', '1e309', '/0', '/1e-320', '600/0', '600+10px', '1+2+3', '1e308*10']) {
    assert.equal(parse(raw), null, raw)
  }
  assert.equal(applyNumberChange(600, parse('*1e308')), null)
  assert.equal(new NumberEdit({ value: 600 }).preview('*1e308'), null)
})

test('previews always use the starting model even when the previous input was absolute', () => {
  const edit = new NumberEdit({ value: 100 })
  edit.begin()
  edit.preview('200')
  edit.preview('+1')
  edit.preview('+10')
  assert.equal(edit.value, 110)
  assert.equal(edit.sync(500), false)
  assert.deepEqual(edit.commit(), { type: 'add', delta: 10 })
  assert.equal(edit.commit(), null)
  edit.preview('*2')
  assert.equal(edit.value, 220)
  assert.equal(edit.cancel(), 110)
  assert.equal(edit.sync(500), true)
  assert.equal(edit.value, 500)
})

test('a malformed draft cannot commit the previous preview', () => {
  const edit = new NumberEdit()
  edit.preview('1')
  assert.equal(edit.preview('1e'), null)
  assert.equal(edit.commit(), null)
  assert.equal(edit.editing, true)
  assert.equal(edit.cancel(), null)
  assert.equal(edit.editing, false)
})

test('mixed steps accumulate once and can be evaluated independently for each target', () => {
  const edit = new NumberEdit({ value: 'mixed', relativeMinusWhenMixed: true })
  edit.step(3)
  const change = edit.step(-1)
  assert.deepEqual([100, 200].map(n => applyNumberChange(n, change)), [102, 202])
  assert.equal(edit.value, 'mixed')
  edit.commit()
  edit.preview('200')
  assert.deepEqual(edit.preview('-5'), { type: 'add', delta: -5 })
  edit.preview('=-5')
  assert.equal(edit.value, -5)
  assert.equal(edit.cancel(), 'mixed')
})
