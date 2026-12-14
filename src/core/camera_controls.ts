import { Point, Rectangle } from 'palka/geometry'
import type { Camera } from './camera.js'

type Position = { screenX: number, screenY: number }
type Wheel = Position & { deltaX?: number, deltaY?: number }
type Mode = 'pan' | 'zoom'

export interface CameraControlsOptions {
  /** Minimum distance in logical screen units for a zoom box. */
  dragThreshold?: number
  /** Multiplier for wheel translation only. */
  wheelPanScale?: number
  /** Relative zoom change per 100 wheel units. */
  wheelZoomStep?: number
}

/** Navigation in local screen units. The host chooses bindings and fits completed boxes. */
export class CameraControls {
  private gesture: { mode: Mode, start: Point, current: Point } | null = null
  private readonly threshold: number
  private readonly panScale: number
  private readonly zoomStep: number

  constructor(private readonly camera: Camera, {
    dragThreshold = 5, wheelPanScale = 1, wheelZoomStep = 0.1
  }: CameraControlsOptions = {}) {
    if (!Number.isFinite(dragThreshold) || dragThreshold < 0 || !Number.isFinite(wheelPanScale) ||
        !(wheelZoomStep >= 0 && wheelZoomStep < 1)) throw new RangeError('Invalid camera control settings')
    this.threshold = dragThreshold
    this.panScale = wheelPanScale
    this.zoomStep = wheelZoomStep
  }

  get mode(): Mode | null { return this.gesture?.mode ?? null }

  /** World bounds for a preview. */
  get zoomBox(): Rectangle | null {
    if (this.gesture?.mode !== 'zoom') return null
    const { start, current } = this.gesture
    const origin = this.camera.toWorld(start.x, start.y)
    return new Rectangle(origin.x, origin.y,
      (current.x - start.x) / this.camera.zoom, (current.y - start.y) / this.camera.zoom)
  }

  wheel({ screenX, screenY, deltaX = 0, deltaY = 0 }: Wheel, mode: Mode | 'horizontal' = 'pan'): void {
    if (mode === 'zoom') {
      if (!deltaY) return
      const step = deltaY > 0 ? 1 - this.zoomStep : 1 + this.zoomStep
      this.camera.zoomAt(new Point(screenX, screenY), Math.pow(step, Math.abs(deltaY / 100)))
      return
    }
    if (!deltaX && !deltaY) return
    if (mode === 'horizontal' && !deltaX) {
      deltaX = deltaY
      deltaY = 0
    }
    this.camera.panBy(new Point(-deltaX * this.panScale, -deltaY * this.panScale))
  }

  begin(mode: Mode, { screenX, screenY }: Position): void {
    const start = new Point(screenX, screenY)
    this.gesture = { mode, start, current: start }
  }

  move({ screenX, screenY }: Position): void {
    const gesture = this.gesture
    if (!gesture) return
    const previous = gesture.current
    if (previous.x === screenX && previous.y === screenY) return
    gesture.current = new Point(screenX, screenY)
    if (gesture.mode === 'pan') this.camera.panBy(new Point(screenX - previous.x, screenY - previous.y))
  }

  /** Apply a click zoom or return a world rectangle for the host to fit. */
  end(position: Position, clickFactor = 1.5): Rectangle | null {
    const gesture = this.gesture
    if (!gesture) return null
    this.move(position)
    if (this.gesture !== gesture) return null
    const box = this.zoomBox
    this.gesture = null
    if (box && (gesture.start.equals(gesture.current) || gesture.start.distance(gesture.current) < this.threshold)) {
      this.camera.zoomAt(gesture.current, clickFactor)
      return null
    }
    return box
  }

  /** Discard a pending box. Panning already applied to the camera is retained. */
  cancel(): boolean {
    if (!this.gesture) return false
    this.gesture = null
    return true
  }
}
