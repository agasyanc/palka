import { Point } from 'palka/geometry'

export interface AutoPanOptions {
  /** Width of the edge zone in logical screen units. Defaults to 40. */
  margin?: number
  /** Maximum camera speed in logical screen units per second. Defaults to 900. */
  maxSpeed?: number
}

export interface AutoPanBounds {
  x?: number
  y?: number
  width: number
  height: number
}

/** Stateless edge scrolling. The host chooses which drags and frames to advance. */
export class AutoPan {
  readonly margin: number
  readonly maxSpeed: number

  constructor({ margin = 40, maxSpeed = 900 }: AutoPanOptions = {}) {
    if (!Number.isFinite(margin) || margin <= 0 || !Number.isFinite(maxSpeed) || maxSpeed < 0) {
      throw new RangeError('Expected a positive margin and non-negative maximum speed')
    }
    this.margin = margin
    this.maxSpeed = maxSpeed
  }

  private axis(position: number, size: number): number {
    const zone = Math.min(this.margin, size / 2)
    const depth = 1 - Math.min(position, size - position) / zone
    if (depth <= 0) return 0
    const speed = Math.min(1, depth) ** 2
    return position < size / 2 ? speed : -speed
  }

  /** Pass the result to Camera.panBy. Pointer and bounds share local screen coordinates. */
  step(pointer: { x: number; y: number }, bounds: AutoPanBounds, seconds: number): Point {
    const { x = 0, y = 0, width, height } = bounds
    if (!(width > 0 && height > 0 && seconds > 0 && Number.isFinite(seconds))) return Point.zero()
    const dx = this.axis(pointer.x - x, width)
    const dy = this.axis(pointer.y - y, height)
    if (!dx && !dy) return Point.zero()
    const distance = this.maxSpeed * seconds / Math.max(1, Math.hypot(dx, dy))
    return new Point(dx * distance, dy * distance)
  }
}
