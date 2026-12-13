import { Line, Point, type Rectangle } from 'palka/geometry'

/** Point and tolerance use the same coordinates as the controls. */
export interface GizmoQuery {
  point: Point
  tolerance: number
  zoom: number
}

export interface Gizmo<Query, Hit> {
  hitTest(query: Query): Hit | null
}

type Entry<Query, Hit> = Gizmo<Query, Hit> | {
  gizmo: Gizmo<Query, Hit>
  enabled: (query: Query) => boolean
}

/** Caller order defines priority. Gates affect picking only, never drawing. */
export class GizmoGroup<Query, Hit> implements Gizmo<Query, Hit> {
  constructor(private readonly entries: readonly Entry<Query, Hit>[]) {}

  hitTest(query: Query): Hit | null {
    for (const entry of this.entries) {
      let gizmo: Gizmo<Query, Hit>
      if ('hitTest' in entry) gizmo = entry
      else {
        if (!entry.enabled(query)) continue
        gizmo = entry.gizmo
      }
      const hit = gizmo.hitTest(query)
      if (hit !== null) return hit
    }
    return null
  }
}

/** Inclusive radius. Equal distances keep the first candidate in caller order. */
export function nearestHandle<H extends { position: Point }>(
  handles: readonly H[], point: Point, radius: number
): H | null {
  let nearest: H | null = null
  let best = radius
  for (const handle of handles) {
    const distance = handle.position.distance(point)
    if (distance < best || (nearest === null && distance === best)) {
      nearest = handle
      best = distance
    }
  }
  return nearest
}

export type Corner = 'nw' | 'ne' | 'se' | 'sw'
export type Side = 'n' | 'e' | 's' | 'w'

export interface TransformGizmoOptions {
  corners?: boolean | readonly Corner[]
  sides?: boolean | readonly Side[]
  rotate?: boolean | readonly Corner[]
  body?: boolean
  /** Offset on each axis, in the same coordinates as the bounds. */
  rotateOffset?: number
}

type Grip = { type: 'corner'; axis: Corner; position: Point; pivot: Point }
type Edge = { type: 'side'; axis: Side; position: Point; pivot: Point; line: Line }
type Rotation = { type: 'rotate'; axis: Corner; position: Point; corner: Point }
export type TransformHit = Grip | Edge | Rotation | { type: 'body'; axis: 'center' }

function enabled<A extends string>(axes: boolean | readonly A[] | undefined, axis: A): boolean {
  return axes === undefined || axes === true || (axes !== false && axes.indexOf(axis) >= 0)
}

/** A snapshot of an axis-aligned frame. Grips use the opposite magnet for scaleFromDrag. */
export class TransformGizmo implements Gizmo<GizmoQuery, TransformHit> {
  readonly bounds: Rectangle
  readonly corners: readonly Grip[]
  readonly sides: readonly Edge[]
  readonly rotations: readonly Rotation[]
  readonly body: boolean

  constructor(bounds: Rectangle, options: TransformGizmoOptions = {}) {
    this.bounds = bounds.copy()
    this.body = options.body ?? true
    const corners: Grip[] = []
    const sides: Edge[] = []
    const rotations: Rotation[] = []
    const offset = options.rotateOffset ?? 6
    const { a, b, c, d } = bounds
    const corner = (axis: Corner, position: Point, x: number, y: number) => {
      if (enabled(options.corners, axis)) {
        corners.push({ type: 'corner', axis, position, pivot: new Point(x, y) })
      }
      if (enabled(options.rotate, axis)) {
        const handle = new Point(position.x - x * offset, position.y - y * offset)
        rotations.push({ type: 'rotate', axis, position: handle, corner: position })
      }
    }
    const side = (axis: Side, start: Point, end: Point, x: number, y: number) => {
      if (!enabled(options.sides, axis)) return
      const position = new Point((start.x + end.x) / 2, (start.y + end.y) / 2)
      sides.push({ type: 'side', axis, position, pivot: new Point(x, y), line: new Line(start, end) })
    }
    corner('nw', a, 1, 1)
    corner('ne', b, -1, 1)
    corner('se', c, -1, -1)
    corner('sw', d, 1, -1)
    side('n', a, b, 0, 1)
    side('e', b, c, -1, 0)
    side('s', c, d, 0, -1)
    side('w', d, a, 1, 0)
    this.corners = corners
    this.sides = sides
    this.rotations = rotations
  }

  hitTest({ point, tolerance }: GizmoQuery): TransformHit | null {
    return defaultTester.hitTest(this, point, tolerance)
  }
}

export class TransformGizmoHitTester {
  hitTest(frame: TransformGizmo, point: Point, tolerance: number): TransformHit | null {
    const { bounds } = frame
    if (bounds.width === 0 || bounds.height === 0) {
      if (frame.body && bounds.contains(point, tolerance)) return { type: 'body', axis: 'center' }
      if (bounds.is_zero) return null
    }
    for (const grip of frame.corners) if (grip.position.distance(point) < tolerance) return grip
    for (const edge of frame.sides) if (edge.line.distance(point) < tolerance / 2) return edge
    for (const rotation of frame.rotations) if (rotation.position.distance(point) < tolerance * 2) return rotation
    return frame.body && bounds.contains(point) ? { type: 'body', axis: 'center' } : null
  }
}

const defaultTester = new TransformGizmoHitTester()
