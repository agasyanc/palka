import { numberConstraint } from 'palka/number'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Property, ValueType } from 'palka/properties'
import { PropertyAddress, Track, Interpolator, EvaluationContext, Expression } from 'palka/animation'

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

test('custom sources read tracks once per frame and share only the environment across times', () => {
  const output = new PropertyAddress('output', opacity)
  const fade = new Track(address, keys, Interpolator.linear)
  const environment = Object.freeze({ gain: 2 })
  let calls = 0
  const source = {
    address: output,
    sample(time, frame) {
      calls++
      assert.equal(frame.time, time)
      return frame.read(address, photo) * frame.environment.gain
    }
  }
  const a = new EvaluationContext(.5, [source, fade], { environment })
  const b = a.at(1)
  const c = a.at(.5, { gain: 0 })
  assert.equal(c.read(output, photo), 0)
  assert.equal(b.environment, environment)
  assert.equal(b.read(output, photo), 1)
  assert.equal(a.read(output, photo), .5)
  assert.equal(a.read(output, photo), .5)
  assert.equal(calls, 3)
  assert.equal(fade.sample(.5), .25)
  assert.equal(photo.opacity, .3)
  assert.throws(() => new EvaluationContext(1, [source, source]), /Duplicate/)
})

test('a source can sample a dependency at another time with the same environment', () => {
  const output = new PropertyAddress('delayed', opacity)
  const frame = new EvaluationContext(3, [
    { address, sample: (time, ctx) => time * ctx.environment.rate },
    { address: output, sample: (time, ctx) => ctx.at(time - 1).read(address, photo) }
  ], { environment: { rate: .25 } })
  assert.equal(frame.read(output, photo), .5)
  assert.equal(frame.read(address, photo), .75)
})

test('a failed source leaves no stale cache or cycle marker', () => {
  const other = new PropertyAddress('other', opacity)
  let cycle = true
  const frame = new EvaluationContext(1, [
    { address, sample: (_, ctx) => ctx.read(other, photo) },
    { address: other, sample: (t, ctx) => cycle ? ctx.read(address, photo) : t }
  ])
  assert.equal(frame.environment, undefined)
  assert.throws(() => frame.read(address, photo), /Circular/)
  cycle = false
  assert.equal(frame.read(address, photo), 1)
})

test('base and read share a source but cache the expression separately for each frame', () => {
  let samples = 0, evaluations = 0
  const source = { address, sample(time) { samples++; return time } }
  const boost = new Expression(address, (value, ctx) => {
    evaluations++
    assert.equal(ctx.base(address, photo), value)
    return value * ctx.environment.gain
  })
  const frame = new EvaluationContext(.25, [source], { expressions: [boost], environment: { gain: 2 } })
  assert.equal(frame.base(address, photo), .25)
  assert.equal(evaluations, 0)
  assert.equal(frame.read(address, photo), .5)
  assert.equal(frame.read(address, photo), .5)
  assert.equal(frame.base(address, photo), .25)
  assert.deepEqual([samples, evaluations], [1, 1])
  assert.equal(frame.at(.5).read(address, photo), 1)
  assert.equal(frame.at(.25, {gain:0}).read(address, photo), 0)
  assert.deepEqual([samples, evaluations], [3, 3])
  assert.equal(frame.read(address, photo), .5)
})

test('model expressions and tracks share dependencies across a diamond', () => {
  const prop = id => new PropertyAddress('photo', new Property(id, number, () => 1))
  const a = prop('a'), b = prop('b'), total = prop('total')
  let calls = 0
  const frame = new EvaluationContext(1, [new Track(address, keys, Interpolator.linear)], {
    expressions: [
      new Expression(address, value => { calls++; return value * 4 }),
      new Expression(a, (value, ctx) => value + ctx.read(address, photo)),
      new Expression(b, (value, ctx) => value - ctx.read(address, photo)),
      new Expression(total, (_, ctx) => ctx.read(a, photo) * ctx.read(b, photo))
    ]
  })
  assert.equal(frame.read(total, photo), -3)
  assert.equal(frame.base(a, photo), 1)
  assert.equal(frame.base(address, photo), .5)
  assert.equal(calls, 1)
  assert.equal(photo.opacity, .3)
})

test('duplicate expressions and incompatible address aliases fail even on cache hits', () => {
  const expr = new Expression(address, value => value)
  assert.throws(() => new EvaluationContext(0, [], { expressions: [expr, expr] }), /Duplicate expression/)
  const frame = new EvaluationContext(0, [], { expressions: [expr] })
  assert.equal(frame.read(address, photo), .3)
  const bad = new PropertyAddress('photo', new Property('opacity', new ValueType('other'), () => 0))
  assert.throws(() => frame.read(bad, photo), /type mismatch/)
})

test('direct, indirect and mixed cycles fail without poisoning independent or retried reads', () => {
  const other = new PropertyAddress('other', opacity)
  const self = new Expression(address, (_, ctx) => ctx.read(address, photo))
  const direct = new EvaluationContext(0, [], { expressions: [self] })
  assert.throws(() => direct.read(address, photo), /Circular/)
  assert.equal(direct.base(address, photo), .3)
  const via = new Expression(address, (_, ctx) => ctx.read(other, photo))
  for (const mixed of [true, false]) {
    let cycle = true
    const back = (_, ctx) => cycle ? ctx.read(address, photo) : 0
    const frame = new EvaluationContext(0, mixed ? [{address:other, sample:back}] : [], {
      expressions: mixed ? [via] : [via, new Expression(other, back)]
    })
    assert.throws(() => frame.read(address, photo), /Circular/)
    cycle = false
    assert.equal(frame.read(address, photo), 0)
  }
})

test('recursive time offsets are bounded and release the depth counter after failure', () => {
  let stop = false
  const echo = new Expression(address, (value, ctx) =>
    stop && ctx.time <= 0 ? value : ctx.at(ctx.time - 1).read(address, photo))
  const frame = new EvaluationContext(2, [], { expressions: [echo] })
  assert.throws(() => frame.read(address, photo), /Evaluation depth exceeded/)
  stop = true
  assert.equal(frame.read(address, photo), .3)
})

test('standard numbers interpolate, legacy numbers and discrete types hold up to the exact key', () => {
  const make = (type, from, to) => new Track(
    new PropertyAddress('item', new Property('value', type, item => item.value)),
    [{time:0,value:from}, {time:2,value:to}]
  )
  const linear = make(ValueType.number, 2, 6)
  assert.equal(linear.sample(1), 4)
  assert.equal(linear.withKey(1, 10).sample(.5), 6)
  for (const [type, from, to] of [
    [new ValueType('number'), 2, 6],
    [ValueType.boolean, false, true],
    [ValueType.string, 'first', 'second']
  ]) {
    const track = make(type, from, to)
    assert.equal(track.sample(1.99), from)
    assert.equal(track.sample(2), to)
  }
})

test('outgoing key overrides track, track overrides mix, expressions receive the sampled result', () => {
  const type = new ValueType('quadratic', {mix: (a,b,t) => a + (b-a)*t*t})
  const at = new PropertyAddress('photo', new Property('opacity', type, p => p.opacity))
  const frames = [
    { time:0, value:0, interpolator:Interpolator.step() },
    { time:1, value:4 },
    { time:2, value:8 }
  ]
  const custom = new Track(at, frames)
  const linear = new Track(at, frames, Interpolator.linear)
  assert.equal(custom.sample(.5), 0)
  assert.equal(linear.sample(.5), 0)
  assert.equal(custom.sample(1.5), 5)
  assert.equal(linear.sample(1.5), 6)
  const frame = new EvaluationContext(1.5, [custom], {
    expressions: [new Expression(at, value => value * 2)]
  })
  assert.equal(frame.base(at, photo), 5)
  assert.equal(frame.read(at, photo), 10)
})

test('rounding follows the expression and dependencies can choose raw or normalized values', () => {
  const copies = new PropertyAddress('shape', new Property('copies', ValueType.number, p => p.copies,
    {normalize:numberConstraint({min:1, round:'nearest'})}))
  const shape = Object.freeze({copies:1})
  const count = new Track(copies, [{time:0,value:1},{time:1,value:4}])
  const frame = new EvaluationContext(.2, [count], {expressions:[
    new Expression(copies, value => value * 2),
    new Expression(address, (_, ctx) => ctx.read(copies, shape) + ctx.base(copies, shape))
  ]})
  assert.equal(count.sample(.2), 1.6)
  assert.equal(frame.base(copies, shape), 1.6)
  assert.equal(frame.read(copies, shape), 3)
  assert.equal(frame.read(address, photo), 4.6)
  assert.equal(shape.copies, 1)
})

test('target limits apply to live model values and after overshoot without changing the source', () => {
  const amount = new Property('amount', ValueType.number, p => p.amount,
    {normalize:(value, target) => Math.min(target.max, value)})
  const at = new PropertyAddress('item', amount)
  const target = {amount:1.4,max:1}
  const frame = new EvaluationContext(0)
  assert.equal(frame.read(at,target), 1)
  target.max = .8
  assert.equal(frame.read(at,target), .8)
  assert.equal(amount.get(target), 1.4)
  const scaled = new EvaluationContext(0, [], {expressions:[new Expression(at, value => value / 2)]})
  assert.equal(scaled.read(at,target), .7)
  assert.equal(scaled.base(at,target), 1.4)
})
