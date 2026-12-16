import { Point } from 'palka/geometry'

/** Both control points are offsets from the same anchor. */
export interface BezierHandles {
  readonly incoming: Point
  readonly outgoing: Point
}

export type HandleMode = 'free' | 'aligned' | 'mirrored'

function check(point: Point): void {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new RangeError('Expected finite coordinates')
}

function scaled(x: number, y: number, factor: number): Point {
  if (factor === 0) return Point.zero()
  return new Point(x === 0 ? 0 : x * factor, y === 0 ? 0 : y * factor)
}

/** Set one handle to the requested anchor-relative offset, leaving the input pair untouched. */
export function moveHandle(handles: BezierHandles, side: keyof BezierHandles, offset: Point,
  mode: HandleMode = 'free'): BezierHandles {
  if (side !== 'incoming' && side !== 'outgoing') throw new RangeError('Unknown handle side')
  const other = side === 'incoming' ? handles.outgoing : handles.incoming
  check(offset)
  check(other)
  let opposite: Point
  switch (mode) {
    case 'free':
      opposite = other.copy()
      break
    case 'mirrored':
      opposite = scaled(offset.x, offset.y, -1)
      break
    case 'aligned': {
      const length = offset.length()
      const radius = other.length()
      if (!Number.isFinite(length) || !Number.isFinite(radius)) throw new RangeError('Handle length overflow')
      // A collapsed drag has no direction. Never invent one or grow a zero handle.
      opposite = length ? scaled(offset.x / length, offset.y / length, -radius) : other.copy()
      break
    }
    default: throw new RangeError('Unknown handle mode')
  }
  const moved = offset.copy()
  return side === 'incoming' ? { incoming: moved, outgoing: opposite } : { incoming: opposite, outgoing: moved }
}

/** Local centripetal Catmull–Rom tangents expressed as relative cubic Bézier handles.
 * Supply null at an open end. Tension 0 gives the full tangent, 1 collapses it.
 */
export function autoHandles(previous: Point | null, anchor: Point, next: Point | null,
  { tension = 0 }: { tension?: number } = {}): BezierHandles {
  if (!Number.isFinite(tension) || tension < 0 || tension > 1) throw new RangeError('Expected tension in [0, 1]')
  check(anchor)
  if (previous) check(previous)
  if (next) check(next)
  const a = previous ? previous.distance(anchor) : 0
  const b = next ? next.distance(anchor) : 0
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new RangeError('Segment length overflow')
  if (tension === 1) return { incoming: Point.zero(), outgoing: Point.zero() }
  const k = (1 - tension) / 3
  // A repeated point has no chord. Use the other side's one-sided tangent.
  if (!previous || !next || !a || !b) {
    return {
      incoming: previous && a ? previous.subtract(anchor).multiply(k) : Point.zero(),
      outgoing: next && b ? next.subtract(anchor).multiply(k) : Point.zero()
    }
  }

  // Knot intervals are square roots of chord lengths. Weight each handle
  // separately so short segments stay local even beside a very long one.
  const left = Math.sqrt(a), right = Math.sqrt(b)
  const x = (anchor.x - previous.x) / a + (next.x - anchor.x) / b
  const y = (anchor.y - previous.y) / a + (next.y - anchor.y) / b
  return {
    incoming: scaled(x, y, -k * a * (right / (left + right))),
    outgoing: scaled(x, y, k * b * (left / (left + right)))
  }
}
