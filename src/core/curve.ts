type Controls = readonly [x1: number, y1: number, x2: number, y2: number]
type Progress = (time: number) => number
type Slope = (time: number) => number | null

/** Time is local to one interval. Progress may overshoot in either direction. */
export class Curve {
  readonly controls?: Controls
  readonly evaluate: Progress

  /** Local progress per unit of local time, or null at a vertical tangent. */
  readonly derivative: Slope
  readonly hasAnalyticDerivative: boolean

  constructor(rule: Progress, derivative?: Progress)
  constructor(rule: Progress | Controls)
  constructor(rule: Progress | Controls, derivative?: Progress) {
    this.hasAnalyticDerivative = typeof rule !== 'function' || derivative !== undefined
    let map: Progress, slope: Slope
    if (typeof rule === 'function') {
      map = rule
      slope = derivative ?? (time => estimate(this.evaluate, time))
    } else {
      this.controls = Object.freeze([...rule] as const)
      const bezier = cubic(...this.controls)
      map = bezier.map
      slope = bezier.slope
    }
    this.evaluate = time => {
      if (!Number.isFinite(time)) throw new RangeError('Expected finite curve time')
      if (time <= 0) return 0
      if (time >= 1) return 1
      const result = map(time)
      if (!Number.isFinite(result)) throw new RangeError('Expected finite curve progress')
      return result
    }
    this.derivative = time => {
      if (!Number.isFinite(time)) throw new RangeError('Expected finite curve time')
      if (time < 0 || time > 1) return 0
      const result = slope(time)
      if (result !== null && !Number.isFinite(result)) throw new RangeError('Expected finite curve derivative')
      return result
    }
    Object.freeze(this)
  }

  /** Local Bézier handles for a split, or null when local progress cannot represent it. */
  split(time: number): readonly [Curve, Curve] | null {
    if (!(time > 0 && time < 1)) throw new RangeError('Expected an interior curve time')
    if (this === Curve.linear) return [this, this]
    if (!this.controls) return null
    const [x1, y1, x2, y2] = this.controls
    const u = inverse(x1, x2)(time)
    const progress = this.evaluate(time)
    // Equal or nearly equal endpoint values cannot safely normalize an excursion.
    if (Math.abs(progress) < 1e-10 || Math.abs(1 - progress) < 1e-10) return null
    const x = splitAxis(x1, x2, u, time)
    const y = splitAxis(y1, y2, u, progress)
    if (x.some(n => !(n >= 0 && n <= 1)) || !y.every(Number.isFinite)) return null
    return [Curve.bezier(x[0], y[0], x[1], y[1]), Curve.bezier(x[2], y[2], x[3], y[3])]
  }

  static bezier(...controls: Controls): Curve { return new Curve(controls) }

  static readonly linear = new Curve(t => t, () => 1)
  static readonly ease = Curve.bezier(.25, .1, .25, 1)
  static readonly easeIn = Curve.bezier(.42, 0, 1, 1)
  static readonly easeOut = Curve.bezier(0, 0, .58, 1)
  static readonly easeInOut = Curve.bezier(.42, 0, .58, 1)
}

// De Casteljau on one axis, remapped into the two local coordinate systems.
function splitAxis(a: number, b: number, u: number, cut: number): number[] {
  const v = 1 - u
  const p = u * a, q = v * a + u * b, r = v * b + u
  return [p / cut, (v * p + u * q) / cut,
    (v * q + u * r - cut) / (1 - cut), (r - cut) / (1 - cut)]
}

// Second-order differences stay inside the interval, including at the endpoints.
function estimate(map: Progress, t: number): number {
  const h = 1e-5
  if (t >= h && t <= 1-h) return (map(t+h) - map(t-h)) / (2*h)
  const step = t < h ? h : -h
  return (-3*map(t) + 4*map(t+step) - map(t+2*step)) / (2*step)
}

// Solve x(u) = time before sampling y(u). Compile the coefficients once.
function cubic(x1: number, y1: number, x2: number, y2: number): { map: Progress, slope: Slope } {
  if (![x1, y1, x2, y2].every(Number.isFinite) || x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) {
    throw new RangeError('Expected finite Bézier controls with x in [0, 1]')
  }
  if (x1 === y1 && x2 === y2) return { map: t => t, slope: () => 1 }
  const parameter = inverse(x1, x2)
  return {
    map(time) {
      const u = parameter(time), v = 1 - u
      return (3 * v * v * u) * y1 + (3 * v * u * u) * y2 + u * u * u
    },
    slope(time) {
      // If the endpoint handle collapses, take the next chord's slope.
      if (time === 0 && x1 === 0) return y1 === 0 && x2 !== 0 ? y2 / x2 : null
      if (time === 1 && x2 === 1) return y2 === 1 && x1 !== 1 ? (1-y1) / (1-x1) : null
      const u = parameter(time), v = 1 - u
      const dx = x1*v*v + 2*(x2-x1)*u*v + (1-x2)*u*u
      const dy = y1*v*v + 2*(y2-y1)*u*v + (1-y2)*u*u
      return dx === 0 ? null : dy / dx
    }
  }
}

function inverse(x1: number, x2: number): Progress {
  const c = 3 * x1, b = 3 * (x2 - x1) - c, a = 1 - b - c
  // Mirror the second half to avoid cancellation near a flat right endpoint.
  const reverseC = 3 * (1 - x2), reverseB = 3 * (x2 - x1) - reverseC
  function solve(t: number, b: number, c: number): number {
    let low = 0, high = 1, u = t
    for (let i = 0; i < 48; i++) {
      const error = ((a * u + b) * u + c) * u - t
      if (error === 0) break
      if (error < 0) low = u
      else high = u
      // Keep Newton steps inside the bracket and bisect near flat tangents.
      const slope = (3 * a * u + 2 * b) * u + c
      const next = i < 8 && slope > 1e-10 ? u - error / slope : NaN
      if (Math.abs(next - u) < 1e-12) return next
      if (next > low && next < high) {
        u = next
      } else {
        u = (low + high) / 2
        if (high - low < 1e-12) break
      }
    }
    return u
  }
  // The only interior stationary point has an exact inverse.
  if (x1 === 1 && x2 === 0) return time => .5 + Math.cbrt((time - .5) / 4)
  return time => time <= .5 ? solve(time, b, c) : 1 - solve(1 - time, reverseB, reverseC)
}
