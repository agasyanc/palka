import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Property, ValueType } from 'palka/properties'
import { PropertyAddress, Track, Interpolator, EvaluationContext } from 'palka/animation'

const number = new ValueType('number')
const opacity = new Property('opacity', number, p => p.opacity)
const address = new PropertyAddress('photo', opacity)
const photo = Object.freeze({ opacity: 0.3 })
const keys = [{time: 0, value: 0}, {time: 2, value: 1}]

test('address uses structural path and channel identity even for IDs with separators', () => {
  const path = ['a/b']
  const make = (path, channel) => new PropertyAddress('o', opacity, {path, channel})
  const a = make(path, 'x')
  path.push('c')
  assert.equal(a.key, make(['a/b'], 'x').key)
  assert.equal(new Set([a, make(['a','b'],'x'), make(['a/b'],'y'), make(['a/b'])].map(a => a.key)).size, 4)
  assert.throws(() => a.path.push('b'))
  assert.throws(() => make([' ']))
  assert.throws(() => make([], ''))
  assert.throws(() => new PropertyAddress('', opacity))
})

test('sort a private copy, clamp both ends, select exact keys and outgoing rules', () => {
  const input = [{time: 5, value: 7}, {time: 1, value: 3, interpolator: Interpolator.step()}, {time: -1, value: 1}]
  const track = new Track(address, input, Interpolator.linear)
  assert.equal(input[0].time, 5)
  input[1].value = 8
  assert.deepEqual([-10, -1, 0, 1, 4, 5, 6].map(t => track.sample(t)), [1,1,2,3,3,7,7])
  assert.equal(new Track(address, [keys[0]]).sample(100), 0)
  assert.equal(new Track(address, [{time:-1e308,value:0},{time:1e308,value:1}], Interpolator.linear).sample(0), .5)
})

test('custom values, step visibility and live untracked fallback coexist in one frame', () => {
  const point = new PropertyAddress('photo', new Property('center', new ValueType('point'), p => p.center))
  const visible = new PropertyAddress('photo', new Property('visible', new ValueType('boolean'), p => p.visible))
  const curve = new Interpolator((a,b,t) => ({x:a.x+(b.x-a.x)*t*t, y:a.y+(b.y-a.y)*t}))
  const frame = new EvaluationContext(1, [
    new Track(point, [{time:0,value:{x:2,y:1}}, {time:2,value:{x:10,y:9}}], curve),
    new Track(visible, [{time:0,value:false}, {time:2,value:true}])
  ])
  assert.deepEqual(frame.read(point, photo), {x:4,y:5})
  assert.equal(frame.read(visible, photo), false)
  assert.equal(frame.at(2).read(visible, photo), true)
  assert.equal(frame.read(address, photo), .3)
  assert.equal(frame.read(address, {opacity: 0}), 0)
})

test('share only the index across frames and reuse samples by address', () => {
  let calls = 0
  const mix = new Interpolator((a,b,t) => { calls++; return t })
  const a = new EvaluationContext(.5, [new Track(address, keys, mix)])
  const b = a.at(1)
  assert.equal(b.read(address, photo), .5)
  assert.equal(a.read(address, photo), .25)
  const other = new PropertyAddress('photo', new Property('opacity', number, p => p.opacity))
  assert.equal(a.read(other, photo), .25)
  assert.equal(calls, 2)
  assert.equal(photo.opacity, .3)
  assert.throws(() => { a.time = 7 })
  const bad = new PropertyAddress('photo', new Property('opacity', new ValueType('number'), p => p.opacity))
  assert.throws(() => a.read(bad, photo), /type mismatch/)
})

test('reject ambiguous tracks and invalid times', () => {
  const track = new Track(address, keys)
  assert.throws(() => new Track(address, []))
  assert.throws(() => new Track(address, [keys[0], keys[0]]), /Duplicate/)
  assert.throws(() => new EvaluationContext(0, [track, track]), /Duplicate/)
  for (const t of [NaN, Infinity, -Infinity]) {
    assert.throws(() => track.sample(t))
    assert.throws(() => new Track(address, [{time:t,value:0}]))
    assert.throws(() => new EvaluationContext(t))
  }
})

test('recursive reads fail without poisoning the cache', () => {
  let recursive = true
  const mix = new Interpolator(() => recursive ? frame.read(address, photo) : 0)
  const frame = new EvaluationContext(1, [new Track(address, keys, mix)])
  assert.throws(() => frame.read(address, photo), /Circular/)
  recursive = false
  assert.equal(frame.read(address, photo), 0)
})
