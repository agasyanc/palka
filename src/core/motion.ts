export { velocityAt, type VelocityOptions } from './velocity.js'
import type { Interpolator } from 'palka/animation'
import { ArcLengthTable, cubicDerivative, cubicPoint, cubicTangent, splitCubic, type BezierSegment } from 'palka/bezier'
import { Point } from 'palka/geometry'

export interface MotionOptions {
  readonly parameterization?: 'distance' | 'parameter'
}

/** Relative handles: p1 = from + outgoing, p2 = to + incoming. */
export class CubicMotion implements Interpolator<Point> {
  readonly outgoing: Point
  readonly incoming: Point
  readonly parameterization: 'distance' | 'parameter'
  private readonly tables = new WeakMap<Point, WeakMap<Point, ArcLengthTable>>()

  constructor(outgoing: Point, incoming: Point, options: MotionOptions = {}) {
    if (![outgoing.x, outgoing.y, incoming.x, incoming.y].every(Number.isFinite)) {
      throw new RangeError('Expected finite motion handles')
    }
    this.outgoing = Object.freeze(outgoing.copy())
    this.incoming = Object.freeze(incoming.copy())
    this.parameterization = options.parameterization ?? 'distance'
    if (this.parameterization !== 'distance' && this.parameterization !== 'parameter') {
      throw new RangeError('Unknown motion parameterization')
    }
    Object.freeze(this)
  }

  segment(from: Point, to: Point): BezierSegment {
    return {p0:from, p1:from.add(this.outgoing), p2:to.add(this.incoming), p3:to}
  }

  table(from: Point, to: Point): ArcLengthTable {
    let ends = this.tables.get(from)
    if (!ends) this.tables.set(from, ends = new WeakMap())
    let table = ends.get(to)
    if (!table || !table.curve.p0.equals(from) || !table.curve.p3.equals(to)) {
      table = new ArcLengthTable(this.segment(from, to))
      ends.set(to, table)
    }
    return table
  }

  /** Split at eased progress, measured in the same units as mix(). */
  split(from: Point, to: Point, progress: number): readonly [CubicMotion, CubicMotion] | null {
    if (!Number.isFinite(progress)) throw new RangeError('Expected finite motion progress')
    if (progress <= 0 || progress >= 1) return null
    const table = this.parameterization === 'distance' ? this.table(from, to) : undefined
    const u = table?.length ? table.parameterAt(progress * table.length) : progress
    if (u <= 0 || u >= 1) return null
    const [left, right] = splitCubic(table?.curve ?? this.segment(from, to), u)
    const part = ({p0,p1,p2,p3}: BezierSegment) =>
      new CubicMotion(p1.subtract(p0), p2.subtract(p3), {parameterization: this.parameterization})
    return [part(left), part(right)]
  }

  /** Path direction for increasing progress, independent of the timing curve. */
  tangent(from: Point, to: Point, progress: number): Point | null {
    if (!Number.isFinite(progress)) throw new RangeError('Expected finite motion progress')
    if (this.parameterization === 'parameter') return cubicTangent(this.segment(from, to), progress)
    return distanceTangent(this.table(from, to), progress)
  }

  /** Position change per unit of progress. A sharp reversal has no distance derivative. */
  derivative(from: Point, to: Point, progress: number): Point | null {
    if (!Number.isFinite(progress)) throw new RangeError('Expected finite motion progress')
    if (this.parameterization === 'parameter') return cubicDerivative(this.segment(from, to), progress)
    const table = this.table(from, to)
    if (!table.length) return Point.zero()
    return distanceTangent(table, progress)?.multiply(table.length) ?? null
  }

  mix = (from: Point, to: Point, progress: number): Point => {
    if (!Number.isFinite(progress)) throw new RangeError('Expected finite motion progress')
    if (this.parameterization === 'parameter') return cubicPoint(this.segment(from, to), progress)
    const table = this.table(from, to)
    if (progress >= 0 && progress <= 1) return table.pointAt(table.length * progress)
    const before = progress < 0
    const endpoint = before ? table.curve.p0 : table.curve.p3
    const tangent = distanceTangent(table, progress)
    return tangent ? endpoint.add(tangent.multiply((before ? progress : progress-1) * table.length))
      : endpoint.copy()
  }
}

function distanceTangent(table: ArcLengthTable, progress: number): Point | null {
  const u = progress <= 0 ? 0 : progress >= 1 ? 1 : table.parameterAt(progress * table.length)
  return cubicTangent(table.curve, u)
}

export const Motion = Object.freeze({
  cubic(outgoing: Point, incoming: Point, options?: MotionOptions): CubicMotion {
    return new CubicMotion(outgoing, incoming, options)
  }
})
