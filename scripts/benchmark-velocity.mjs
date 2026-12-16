// Run after npm run build. Samples use seconds and scene units.
import { performance } from 'node:perf_hooks'
import { Curve, EvaluationContext, Interpolator, PropertyAddress, Track } from 'palka/animation'
import { Point } from 'palka/geometry'
import { Motion, velocityAt } from 'palka/motion'
import { Property, ValueType } from 'palka/properties'

const item = { position: new Point() }
const address = new PropertyAddress('item', new Property('position', new ValueType('point'), o => o.position))
const from = item.position, to = new Point(480, 0)
const duration = 2, options = { step: .001, start: 0, end: duration }
const times = Float64Array.from({ length: 20001 }, (_, i) => duration*i/20000)
const numeric = { ...options, method: 'numeric' }
const analytic = { ...options, method: 'analytic' }
let checksum = 0

function measure(fn) {
  const start = performance.now()
  let sum = 0
  for (const t of times) {
    const v = fn(t)
    sum += v.x + v.y
  }
  checksum += sum
  return performance.now() - start
}

console.log(process.version, process.platform, process.arch, times.length, 'samples, median of 9 runs (ms)')
function compare(label, track, reference, extra = {}) {
  const methods = {
    auto: t => velocityAt(track, t, options),
    analytic: t => velocityAt(track, t, analytic),
    numeric: t => velocityAt(track, t, numeric),
    ...extra
  }
  const names = Object.keys(methods)
  const timings = Object.fromEntries(names.map(name=>[name,[]]))
  let maxError = 0
  for (const t of times) {
    const expected = reference ? reference(t) : methods.analytic(t)
    if (expected.distance(methods.auto(t)) > 1e-8) throw Error('Unexpected auto velocity')
    maxError = Math.max(maxError, expected.distance(methods.numeric(t)))
  }
  for (let round=0; round<12; round++) {
    for (const name of names) {
      const ms = measure(methods[name])
      if (round>=3) timings[name].push(ms)
    }
    names.push(names.shift())
  }
  const median = Object.fromEntries(names.map(name=>[name,timings[name].sort((a,b)=>a-b)[4].toFixed(2)]))
  console.log(label, median, 'max numeric error', maxError.toPrecision(4))
}

for (const parameterization of ['parameter', 'distance']) {
  const path = Motion.cubic(new Point(50,400), new Point(-220,-250), {parameterization})
  for (const curve of [Curve.linear, Curve.easeInOut]) {
    const track = new Track(address, [{time:0,value:from,curve,interpolator:path},{time:duration,value:to}])
    const reference = t => path.derivative(from,to,curve.evaluate(t/duration)).multiply(curve.derivative(t/duration)/duration)
    const extra = {}
    if (process.argv.includes('--sources')) {
      const frame = new EvaluationContext(0,[track])
      const position = t => path.mix(from,to,curve.evaluate(t/duration))
      const read = t => frame.at(t).read(address,item)
      extra.direct = reference
      extra.callback = t => velocityAt(position,t,options)
      extra.frame = t => velocityAt(read,t,options)
    }
    compare(parameterization + (curve===Curve.linear?' linear':' easeInOut'),track,reference,extra)
  }
}
const long = new Track(address,Array.from({length:10001},(_,i)=>({
  time:duration*i/10000,value:new Point(i,i%2)
})),new Interpolator({
  mix:(a,b,t)=>a.add(b.subtract(a).multiply(t)),
  derivative:(a,b)=>b.subtract(a)
}))
compare('10001 keys',long)
if (!Number.isFinite(checksum)) throw Error('Invalid velocity')
