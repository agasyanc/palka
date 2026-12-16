import { Point } from 'palka/geometry'
import { cubicPoint, type BezierSegment } from './cubic.js'

function snapshot(p: Point): Point {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new RangeError('Expected finite control points')
  return Object.freeze(new Point(p.x, p.y))
}

/** A snapshot of one cubic. Distances use the same units as the control points. */
export class ArcLengthTable {
  readonly curve: BezierSegment
  readonly length: number
  private readonly samples: Float64Array

  constructor({ p0, p1, p2, p3 }: BezierSegment) {
    this.curve = Object.freeze({ p0: snapshot(p0), p1: snapshot(p1), p2: snapshot(p2), p3: snapshot(p3) })
    const scale = p0.distance(p1) + p1.distance(p2) + p2.distance(p3)
    if (!Number.isFinite(scale)) throw new RangeError('Curve length overflow')
    const ax = p1.x - p0.x, bx = p2.x - p1.x, cx = p3.x - p2.x
    const ay = p1.y - p0.y, by = p2.y - p1.y, cy = p3.y - p2.y
    const speed = (t: number) => {
      const v = 1 - t
      return 3 * Math.hypot(v*v*ax + 2*v*t*bx + t*t*cx, v*v*ay + 2*v*t*by + t*t*cy)
    }

    // Triples of parameter, cumulative length and speed. Compare Simpson
    // estimates and check the midpoint of the cubic distance approximation.
    const samples = [0, 0, speed(0)]
    let length = 0
    function visit(a: number, b: number, left: number, mid: number, right: number, depth: number) {
      const h = b - a, center = (a + b) / 2
      const q1 = speed(a + h/4), q3 = speed(b - h/4)
      const first = h/12 * (left + 4*q1 + mid)
      const total = first + h/12 * (mid + 4*q3 + right)
      const coarse = h/6 * (left + 4*mid + right)
      const halfway = total/2 + h/8 * (left - right)
      // Nonnegative Bézier derivative controls keep distance monotone.
      if (depth < 18 && (depth < 3 || Math.abs(total - coarse) > scale * h * 1e-7 ||
          Math.abs(first - halfway) > scale * 1e-8 || h * (left + right) > 3 * total + scale * 1e-14)) {
        visit(a, center, left, q1, mid, depth + 1)
        visit(center, b, mid, q3, right, depth + 1)
      } else {
        length += total
        samples.push(b, length, right)
      }
    }
    if (scale > 0) visit(0, 1, samples[2], speed(.5), speed(1), 0)
    if (!Number.isFinite(length)) throw new RangeError('Curve length overflow')
    this.length = length
    this.samples = new Float64Array(samples)
    Object.freeze(this)
  }

  /** Invert distance by binary search and a bounded local Hermite solve. */
  parameterAt(distance: number): number {
    if (!Number.isFinite(distance)) throw new RangeError('Expected a finite distance')
    if (distance <= 0 || !this.length) return 0
    if (distance >= this.length) return 1
    const s = this.samples
    let low = 0, high = s.length/3 - 1
    while (high - low > 1) {
      const mid = (low + high) >>> 1
      if (s[3*mid+1] <= distance) low = mid
      else high = mid
    }
    const i = 3*low, h = s[i+3] - s[i]
    const target = distance - s[i+1], span = s[i+4] - s[i+1]
    if (target === 0) return s[i]
    const c = h*s[i+2], b = 3*span - 2*c - h*s[i+5], a = span - b - c
    let u = target/span, lo = 0, hi = 1
    for (let k = 0; k < 32; k++) {
      const error = ((a*u+b)*u+c)*u - target
      if (Math.abs(error) <= this.length * 1e-13) break
      if (error < 0) lo = u
      else hi = u
      const derivative = (3*a*u+2*b)*u+c
      const next = k < 8 && derivative > 0 ? u - error/derivative : NaN
      u = next > lo && next < hi ? next : (lo+hi)/2
    }
    return s[i] + u*h
  }

  pointAt(distance: number): Point {
    return cubicPoint(this.curve, this.parameterAt(distance))
  }
}
