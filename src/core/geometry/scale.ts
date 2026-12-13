import Point from './point.js'
import type Rectangle from './rectangle.js'
import { snapValue } from '../snapping.js'

export interface ScaleDragOptions {
  bounds: Rectangle
  /** Fixed side or corner in normalized box coordinates (-1, 0, 1 per axis). */
  pivot: Point
  delta: Point
  centered?: boolean
  uniform?: boolean
  /** Distance in the same units as bounds and delta. Defaults to no snapping. */
  tolerance?: number
  /** Scale factors in tie-breaking order. */
  stops?: readonly number[]
}

const defaultStops = [0, -1, 1]

function axisScale(span: number, delta: number, stops: readonly number[], tolerance: number): number {
  if (!span || !delta) return 1
  const length = span + delta
  const factor = length / span
  if (!(tolerance > 0)) return factor
  const nearest = snapValue(factor, stops)
  // Compare in world units to keep the threshold exact at the edge of a snap zone.
  return Math.abs(length - nearest * span) < tolerance ? nearest : factor
}

/** Scale from the initial bounds and total drag, including signed reflections. */
export function scaleFromDrag({
  bounds, pivot, delta, centered = false, uniform = false, tolerance = 0, stops = defaultStops
}: ScaleDragOptions) {
  const size = centered ? bounds.half_size : bounds.size
  const x = axisScale(size.x, -pivot.x * delta.x, stops, tolerance)
  const y = axisScale(size.y, -pivot.y * delta.y, stops, tolerance)
  const magnitude = Math.max(Math.abs(x), Math.abs(y))
  const factor = uniform
    ? new Point(x < 0 ? -magnitude : magnitude, y < 0 ? -magnitude : magnitude)
    : new Point(x, y)
  return { factor, origin: centered ? bounds.center : bounds.position_at_magnet(pivot) }
}
