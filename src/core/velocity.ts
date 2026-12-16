import { Point } from 'palka/geometry'
import type { Track } from './animation.js'
import { interval, intervalIndex, fraction } from './interval.js'

type Coordinates = Pick<Point, 'x' | 'y'>
type Position = (time: number) => Coordinates

interface PositionTrack {
  readonly keys: readonly { readonly time: number }[]
  sample(time: number): Coordinates
}

export interface VelocityOptions {
  /** Auto uses numeric sampling only if an analytic rule is unavailable. */
  readonly method?: 'auto' | 'analytic' | 'numeric'
  /** Maximum sampling step, in the same time units as the source. */
  readonly step: number
  /** Optional boundaries of one continuous interval, including its endpoint limits. */
  readonly start?: number
  readonly end?: number
  /** Request a one-sided estimate, in increasing time on either side. */
  readonly side?: 'incoming' | 'outgoing'
}

/** Estimate the velocity inside a continuous interval. At a join choose the
 * outgoing interval by default, except at the last key or explicit end. */
export function velocityAt(source: Position | PositionTrack, time: number,
  { step, start, end, side, method = 'auto' }: VelocityOptions): Point | null {
  if (method !== 'auto' && method !== 'analytic' && method !== 'numeric') throw new RangeError('Invalid velocity method')
  if (!Number.isFinite(time) || !Number.isFinite(step) || step <= 0) {
    throw new RangeError('Expected finite time and a positive finite step')
  }
  if ((start !== undefined && !Number.isFinite(start)) || (end !== undefined && !Number.isFinite(end)) ||
    (start !== undefined && end !== undefined && start > end)) throw new RangeError('Invalid velocity interval')
  if (side !== undefined && side !== 'incoming' && side !== 'outgoing') throw new RangeError('Invalid velocity side')
  let low = start ?? -Infinity, high = end ?? Infinity
  if (time < low || time > high || low === high) return null
  if ((side === 'incoming' && time === low) || (side === 'outgoing' && time === high)) return null
  let sample: Position
  if (typeof source === 'function') {
    if (method === 'analytic') return null
    sample = source
  } else {
    const keys = source.keys
    if (!keys.length) return null
    const last = keys.length - 1
    if (time < keys[0].time || time > keys[last].time || !last) return Point.zero()
    const i = intervalIndex(keys, time, side ?? (time === high ? 'incoming' : undefined))
    if (i < 0 || i === last) return null
    if (method !== 'numeric') {
      const result = analytic(source, i, time)
      if (result !== undefined) return result
      if (method === 'analytic') return null
    }
    low = Math.max(low, keys[i].time)
    high = Math.min(high, keys[i+1].time)
    sample = t => source.sample(t)
  }

  // Never touch a boundary sample: at a Hold jump it belongs to the next key.
  if (!side && time-step > low && time+step < high) {
    const a = time-step, b = time+step
    if (!(a < time && time < b) || !Number.isFinite(b-a)) return null
    // A sampler may reuse a scratch point. Capture coordinates before the next call.
    const {x,y} = sample(a)
    const next = sample(b)
    return checked(new Point((next.x-x)/(b-a), (next.y-y)/(b-a)))
  }
  const forward = side ? side === 'outgoing' : high-time >= time-low
  const room = forward ? high-time : time-low
  const h = Math.min(step, room/4) * (forward ? 1 : -1)
  const a = time+h, b = time+2*h, c = time+3*h
  if (!(a > low && a < high && c > low && c < high) || a === time || a === b || b === c) return null

  // Extrapolate two chord slopes to time. Use actual spacings after rounding.
  const { x: ax, y: ay } = sample(a)
  const { x: bx, y: by } = sample(b)
  const { x: cx, y: cy } = sample(c)
  const first = new Point((bx-ax)/(b-a), (by-ay)/(b-a))
  const second = new Point((cx-bx)/(c-b), (cy-by)/(c-b))
  return checked(first.add(first.subtract(second).multiply(((a-time)+(b-time))/(c-a))))
}

// undefined permits fallback. A known singularity (null) must never be smoothed over.
function analytic(source: PositionTrack, index: number, time: number): Point | null | undefined {
  if (!(interval in source)) return undefined
  const track = source as Pick<Track<unknown, Coordinates>, 'keys' | 'sample' | typeof interval>
  const { rule, hold, curve, from, to, start, end } = track[interval](index)
  if (hold) return Point.zero()
  if (!rule.derivative || (curve && !curve.hasAnalyticDerivative)) return undefined
  const t = fraction(time, start, end)
  const slope = curve ? curve.derivative(t) : 1
  if (slope === null) return null
  const delta = rule.derivative(from, to, curve ? curve.evaluate(t) : t)
  if (delta === null) return null
  const duration = end - start
  const rate = Number.isFinite(duration) ? slope / duration : (slope / 2) / (end / 2 - start / 2)
  return checked(new Point(delta.x * rate, delta.y * rate))
}

function checked(value: Point): Point {
  if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) throw new RangeError('Expected finite velocity')
  return value
}
