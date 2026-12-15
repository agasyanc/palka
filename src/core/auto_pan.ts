import { FrameScheduler, type FrameSource } from './frame.js'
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

export interface AutoPanControllerOptions extends AutoPanOptions {
  /** Read the current viewport, including any insets, on each frame. */
  bounds(): AutoPanBounds
  /** Move the camera and refresh the pending drag under the stationary pointer. */
  pan(delta: Point, pointer: { readonly x: number; readonly y: number }): void
  frames?: FrameSource
  /** Monotonic time in milliseconds. */
  now?: () => number
}

/** One edge-scroll loop per view. The host owns the drag and its history. */
export class AutoPanController {
  private readonly edge: AutoPan
  private readonly frames: FrameScheduler
  private readonly now: () => number
  private pointer = { x: 0, y: 0 }
  private last: number | null = null
  private destroyed = false

  constructor(private readonly options: AutoPanControllerOptions) {
    this.edge = new AutoPan(options)
    this.now = options.now ?? (() => performance.now())
    this.frames = new FrameScheduler(() => this.advance(), options.frames)
  }

  /** Call after the drag threshold, using local screen coordinates. */
  update(pointer: { x: number; y: number }): void {
    if (this.destroyed) return
    this.pointer = { x: pointer.x, y: pointer.y }
    if (this.last !== null) return
    this.last = this.now()
    this.frames.request()
  }

  private advance(): void {
    if (this.last === null) return
    try {
      const now = this.now()
      // Cap the first displacement after a suspended tab or a slow frame.
      const seconds = Math.min(now - this.last, 50) / 1000
      if (seconds <= 0) return this.frames.request()
      const delta = this.edge.step(this.pointer, this.options.bounds(), seconds)
      if (delta.is_zero) return this.stop()
      this.last = now
      this.options.pan(delta, this.pointer)
      // Moving the camera may synchronously cancel the gesture.
      if (this.last !== null) this.frames.request()
    } catch (error) {
      this.stop()
      throw error
    }
  }

  /** End the current drag. A later update starts a fresh clock. */
  stop(): void {
    this.last = null
    this.frames.cancel()
  }

  destroy(): void {
    this.destroyed = true
    this.last = null
    this.frames.destroy()
  }
}
