import Point from './point.js'
import { snapAngle } from '../snapping.js'

/** Round the direction in radians without changing the vector length. */
export function snapDirection(delta: Point, step: number): Point {
  if (delta.is_zero || !(step > 0) || !Number.isFinite(step)) return delta.copy()
  return Point.from_angle(snapAngle(delta.angle(), step), delta.length())
}

interface Target<T> {
  value: number
  order: number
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

const epsilon = 1e-9

class AxisTargets<T> {
  readonly entries: Target<T>[] = []
  sorted?: Target<T>[]
  private queries = 0

  add(value: number, point?: Point, data?: T): void {
    if (!Number.isFinite(value)) return
    this.entries.push({ value, point, data, order: this.entries.length })
    this.sorted = undefined
    this.queries = 0
  }

  prepare(): void {
    if (!this.sorted) this.sorted = this.entries.slice().sort((a, b) => a.value - b.value)
  }

  // Amortize sorting over repeated pointer moves or a single large selection.
  query(count: number): void {
    if (this.sorted || this.entries.length < 128) return
    this.queries += count
    if (this.queries >= 32) this.prepare()
  }
}

// Keep only the best candidate. Do not allocate a Point for each comparison.
class AxisMatch<T> {
  distance = Infinity
  private along = Infinity
  private source?: Point
  private target?: Target<T>

  consider(axis: 'x' | 'y', source: Point, value: number, perpendicular: number,
           targets: AxisTargets<T>, tolerance: number, extra?: Target<T>): void {
    const sorted = targets.sorted
    if (sorted?.length) {
      let lo = 0, hi = sorted.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (sorted[mid].value < value) lo = mid + 1
        else hi = mid
      }
      const left = lo ? value - sorted[lo - 1].value : Infinity
      const right = lo < sorted.length ? sorted[lo].value - value : Infinity
      const gap = Math.min(left, right)
      if (gap < tolerance && gap <= this.distance + epsilon) {
        let start = lo, end = lo
        while (start && value - sorted[start - 1].value <= gap + 2 * epsilon) start--
        while (end < sorted.length && sorted[end].value - value <= gap + 2 * epsilon) end++
        // A stable sort preserves order within a coordinate. Merge opposite
        // equidistant groups in registration order. For near-ties the epsilon
        // comparison can chain through other distances, so use the original scan.
        if (sorted[start].value === sorted[end - 1].value) {
          this.scan(axis, source, value, perpendicular, sorted, tolerance, start, end)
        } else if (left === right && sorted[start].value === sorted[lo - 1].value &&
                   sorted[end - 1].value === sorted[lo].value) {
          let i = start, j = lo
          while (i < lo || j < end) {
            const takeLeft = j === end || (i < lo && sorted[i].order < sorted[j].order)
            this.check(axis, source, value, perpendicular, sorted[takeLeft ? i++ : j++], tolerance)
          }
        } else {
          this.scan(axis, source, value, perpendicular, targets.entries, tolerance)
        }
      }
    } else {
      this.scan(axis, source, value, perpendicular, targets.entries, tolerance)
    }
    if (extra) this.check(axis, source, value, perpendicular, extra, tolerance)
  }

  private scan(axis: 'x' | 'y', source: Point, value: number, perpendicular: number,
               entries: Target<T>[], tolerance: number, start = 0, end = entries.length): void {
    for (let i = start; i < end; i++) this.check(axis, source, value, perpendicular, entries[i], tolerance)
  }

  private check(axis: 'x' | 'y', source: Point, value: number, perpendicular: number,
                target: Target<T>, tolerance: number): void {
    const gap = Math.abs(target.value - value)
    if (gap >= tolerance || gap > this.distance + epsilon) return
    const along = target.point
      ? Math.abs(target.point[axis === 'x' ? 'y' : 'x'] - perpendicular)
      : Infinity
    if (gap < this.distance - epsilon || (Math.abs(gap - this.distance) <= epsilon && along < this.along)) {
      this.distance = gap
      this.along = along
      this.source = source
      this.target = target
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
  private xs = new AxisTargets<T>()
  private ys = new AxisTargets<T>()
  private lines: LineTarget<T>[] = []
  private local = new Map<Point, LineTarget<T>[]>()

  addX(x: number | Point, data?: T): void {
    if (typeof x === 'number') this.xs.add(x, undefined, data)
    else this.xs.add(x.x, x, data)
  }

  addY(y: number | Point, data?: T): void {
    if (typeof y === 'number') this.ys.add(y, undefined, data)
    else this.ys.add(y.y, y, data)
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

  /** Optionally build both axis indexes ahead of the first query. */
  prepare(): void {
    this.xs.prepare()
    this.ys.prepare()
  }

  snapPoint(point: Point, tolerance: number) {
    const result = this.snapDelta([point], Point.zero(), tolerance)
    return { ...result, point: point.add(result.delta) }
  }

  /** Extra axis references apply only to this query and never invalidate the index. */
  snapDelta(sources: readonly Point[], delta: Point, tolerance: number,
            extra?: { x?: Point; y?: Point }): SnapResult<T> {
    if (!(tolerance > 0) || !sources.length) return { delta: delta.copy() }
    this.xs.query(sources.length)
    this.ys.query(sources.length)
    const extraX = extra?.x && { value: extra.x.x, point: extra.x, order: -1 }
    const extraY = extra?.y && { value: extra.y.y, point: extra.y, order: -1 }
    const x = new AxisMatch<T>()
    const y = new AxisMatch<T>()
    for (const source of sources) {
      const px = source.x + delta.x
      const py = source.y + delta.y
      x.consider('x', source, px, py, this.xs, tolerance, extraX)
      y.consider('y', source, py, px, this.ys, tolerance, extraY)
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
