import Point from './point.js'
import Rectangle from './rectangle.js'
import { scaleFromDrag } from './scale.js'

export interface MoveRectOptions {
  rect: Rectangle
  /** Total displacement from the press, in the same units as rect and bounds. */
  delta: Pick<Point, 'x' | 'y'>
  bounds?: Rectangle
}

const handles = {
  'top-left': [-1, -1], top: [0, -1], 'top-right': [1, -1],
  left: [-1, 0], right: [1, 0],
  'bottom-left': [-1, 1], bottom: [0, 1], 'bottom-right': [1, 1]
} as const

export type ResizeHandle = keyof typeof handles
export interface ResizeRectOptions extends MoveRectOptions {
  handle: ResizeHandle
  centered?: boolean
  uniform?: boolean
  minWidth?: number
  minHeight?: number
  maxWidth?: number
  maxHeight?: number
}

/** Preserve size. An oversized axis stays aligned to the start of its bounds. */
export function moveRect({ rect, delta, bounds }: MoveRectOptions): Rectangle {
  let x = rect.x + delta.x
  let y = rect.y + delta.y
  if (bounds) {
    x = Math.max(bounds.left, Math.min(x, bounds.right - rect.width))
    y = Math.max(bounds.top, Math.min(y, bounds.bottom - rect.height))
  }
  return new Rectangle(x, y, rect.width, rect.height)
}

function limit(size: number, min: number, max: number) {
  return Math.max(0, Math.min(max, Math.max(min, size)))
}

// A stationary axis grows symmetrically during proportional side drags.
function capacity(anchor: number, direction: number, start: number, end: number) {
  if (direction > 0) return end - anchor
  if (direction < 0) return anchor - start
  return 2 * Math.min(anchor - start, end - anchor)
}

/** Resize without reflection. Container and maximum sizes take priority over minimums. */
export function resizeRect({
  rect, delta, handle, bounds, centered = false, uniform = false,
  minWidth = 0, minHeight = 0, maxWidth = Infinity, maxHeight = Infinity
}: ResizeRectOptions): Rectangle {
  const [dx, dy] = handles[handle]
  const x = centered ? 0 : dx
  const y = centered ? 0 : dy
  const u = (1 - x) / 2, v = (1 - y) / 2
  let ax = rect.x + rect.width * u, ay = rect.y + rect.height * v
  if (bounds) {
    ax = limit(ax - bounds.left, 0, bounds.width) + bounds.left
    ay = limit(ay - bounds.top, 0, bounds.height) + bounds.top
    maxWidth = Math.min(maxWidth, capacity(ax, x, bounds.left, bounds.right))
    maxHeight = Math.min(maxHeight, capacity(ay, y, bounds.top, bounds.bottom))
  }
  let width: number, height: number
  if (uniform && rect.width && rect.height) {
    const { factor } = scaleFromDrag({
      bounds: rect, delta: new Point(delta.x, delta.y), pivot: new Point(-dx, -dy), centered
    })
    // Choose the largest relative change, including shrinkage along one axis.
    const requested = Math.abs(factor.x - 1) >= Math.abs(factor.y - 1) ? factor.x : factor.y
    const scale = limit(requested, Math.max(minWidth / rect.width, minHeight / rect.height),
      Math.min(maxWidth / rect.width, maxHeight / rect.height))
    width = rect.width * scale
    height = rect.height * scale
  } else {
    const multiplier = centered ? 2 : 1
    width = limit(rect.width + dx * delta.x * multiplier, minWidth, maxWidth)
    height = limit(rect.height + dy * delta.y * multiplier, minHeight, maxHeight)
  }
  return new Rectangle(ax - width * u, ay - height * v, width, height)
}
