import Point from './point.js'
import { snapAngle } from '../snapping.js'

/** Round the direction in radians without changing the vector length. */
export function snapDirection(delta: Point, step: number): Point {
  if (delta.is_zero || !(step > 0) || !Number.isFinite(step)) return delta.copy()
  return Point.from_angle(snapAngle(delta.angle(), step), delta.length())
}

interface Target<T> {
  value: number
  point?: Point
  data?: T
}

interface LineTarget<T> {
  origin: Point
  unit: Point
  data?: T
}

export interface SnapMatch<T = unknown> {
  source: Point
  target: Point
  data?: T
}

export interface SnapResult<T = unknown> {
  delta: Point
  x?: SnapMatch<T>
  y?: SnapMatch<T>
  line?: SnapMatch<T> & LineTarget<T>
}

// Keep only the best candidate. Do not allocate a Point for each comparison.
class AxisMatch<T> {
  distance = Infinity
  private along = Infinity
  private source?: Point
  private target?: Target<T>

  consider(axis: 'x' | 'y', source: Point, value: number, perpendicular: number,
           targets: Target<T>[], tolerance: number): void {
    for (const target of targets) {
      const gap = Math.abs(target.value - value)
      if (gap >= tolerance || gap > this.distance + 1e-9) continue
      const along = target.point
        ? Math.abs(target.point[axis === 'x' ? 'y' : 'x'] - perpendicular)
        : Infinity
      if (gap < this.distance - 1e-9 || (Math.abs(gap - this.distance) <= 1e-9 && along < this.along)) {
        this.distance = gap
        this.along = along
        this.source = source
        this.target = target
      }
    }
  }

  match(axis: 'x' | 'y', delta: Point): SnapMatch<T> | undefined {
    if (!this.source || !this.target) return
    const { source, target } = this
    const point = target.point ?? source.add(delta)
    if (!target.point) point[axis] = target.value
    return { source, target: point, data: target.data }
  }
}

/** Align any number of sources with a single translation in world units. */
export class SnapResolver<T = unknown> {
  private xs: Target<T>[] = []
  private ys: Target<T>[] = []
  private lines: LineTarget<T>[] = []
  private local = new Map<Point, LineTarget<T>[]>()

  addX(x: number | Point, data?: T): void {
    this.xs.push(typeof x === 'number' ? { value: x, data } : { value: x.x, point: x, data })
  }

  addY(y: number | Point, data?: T): void {
    this.ys.push(typeof y === 'number' ? { value: y, data } : { value: y.y, point: y, data })
  }

  addPoint(point: Point, data?: T): void {
    this.addX(point, data)
    this.addY(point, data)
  }

  /** Project onto an infinite line. Supply a source to restrict it to that Point instance. */
  addLine(origin: Point, direction: Point, data?: T, source?: Point): void {
    const length = Math.hypot(direction.x, direction.y)
    if (!length || !Number.isFinite(length)) return
    const unit = new Point(direction.x / length, direction.y / length)
    const line = { origin, unit, data }
    if (!source) this.lines.push(line)
    else {
      const lines = this.local.get(source)
      if (lines) lines.push(line)
      else this.local.set(source, [line])
    }
  }

  snapPoint(point: Point, tolerance: number) {
    const result = this.snapDelta([point], Point.zero(), tolerance)
    return { ...result, point: point.add(result.delta) }
  }

  snapDelta(sources: readonly Point[], delta: Point, tolerance: number): SnapResult<T> {
    if (!(tolerance > 0) || !sources.length) return { delta: delta.copy() }
    const x = new AxisMatch<T>()
    const y = new AxisMatch<T>()
    for (const source of sources) {
      const px = source.x + delta.x
      const py = source.y + delta.y
      x.consider('x', source, px, py, this.xs, tolerance)
      y.consider('y', source, py, px, this.ys, tolerance)
    }

    // A projection replaces both axes together, only if closer than either axis.
    let best = Math.min(tolerance, x.distance, y.distance)
    let line: SnapResult<T>['line']
    function project(source: Point, lines: LineTarget<T>[]) {
      for (const candidate of lines) {
        const { origin, unit } = candidate
        const dx = source.x + delta.x - origin.x
        const dy = source.y + delta.y - origin.y
        const distance = Math.abs(dy * unit.x - dx * unit.y)
        if (distance < best) {
          best = distance
          const t = dx * unit.x + dy * unit.y
          const target = new Point(origin.x + t * unit.x, origin.y + t * unit.y)
          line = { ...candidate, source, target }
        }
      }
    }
    if (best > 0 && (this.lines.length || this.local.size)) {
      for (const source of sources) {
        project(source, this.lines)
        const local = this.local.get(source)
        if (local) project(source, local)
      }
    }
    if (line) return { delta: line.target.subtract(line.source), line }
    const result = delta.copy()
    const mx = x.match('x', delta)
    const my = y.match('y', delta)
    if (mx) result.x = mx.target.x - mx.source.x
    if (my) result.y = my.target.y - my.source.y
    return { delta: result, x: mx, y: my }
  }
}
