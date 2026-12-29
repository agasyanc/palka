import { Watcher } from 'palka/events'
import { Matrix, Point, Rectangle } from 'palka/geometry'

export interface CameraOptions {
  zoom?: number
  pan?: Point
  minZoom?: number
  maxZoom?: number
}

/** Uniform 2D transform. Pan and anchors use local screen units. */
export class Camera extends Watcher {
  readonly minZoom: number
  readonly maxZoom: number
  private scale: number
  private offset: Point

  constructor({ zoom = 1, pan = Point.zero(), minZoom = 1e-6, maxZoom = 1e6 }: CameraOptions = {}) {
    super()
    if (!(minZoom > 0 && minZoom <= maxZoom && Number.isFinite(maxZoom))) {
      throw new RangeError('Expected positive, ordered zoom limits')
    }
    this.minZoom = minZoom
    this.maxZoom = maxZoom
    this.scale = this.clamp(zoom)
    this.offset = this.snapshot(pan)
  }

  get zoom(): number { return this.scale }
  get pan(): Point { return this.offset }

  private clamp(zoom: number): number {
    if (Number.isNaN(zoom)) throw new RangeError('Invalid zoom')
    return Math.max(this.minZoom, Math.min(this.maxZoom, zoom))
  }

  private snapshot(pan: Point): Point {
    if (!Number.isFinite(pan.x) || !Number.isFinite(pan.y)) throw new RangeError('Invalid pan')
    return Object.freeze(new Point(pan.x, pan.y))
  }

  set(zoom: number, pan = this.pan): void {
    zoom = this.clamp(zoom)
    const previousZoom = this.scale
    const previousPan = this.offset
    if (previousPan.equals(pan)) {
      if (previousZoom === zoom) return
    } else {
      this.offset = this.snapshot(pan)
    }
    this.scale = zoom
    this.fire('change', this, previousZoom, previousPan)
  }

  panBy(delta: Point): void {
    this.set(this.zoom, this.pan.add(delta))
  }

  zoomAt(anchor: Point, factor: number): void {
    const zoom = this.clamp(this.zoom * factor)
    if (zoom !== this.zoom) this.set(zoom, this.pan.scale(zoom / this.zoom, anchor))
  }

  /** World to local screen, independent of backing-store resolution. */
  get matrix(): Matrix {
    return new Matrix(this.zoom, 0, 0, this.zoom, this.pan.x, this.pan.y)
  }

  toWorld(x: number, y: number): Point {
    return new Point((x - this.pan.x) / this.zoom, (y - this.pan.y) / this.zoom)
  }

  toScreen(x: number, y: number): Point {
    return new Point(x * this.zoom + this.pan.x, y * this.zoom + this.pan.y)
  }

  visibleRect(width: number, height: number): Rectangle {
    return new Rectangle(-this.pan.x / this.zoom, -this.pan.y / this.zoom, width / this.zoom, height / this.zoom)
  }

  place(world: Point, screen: Point, zoom = this.zoom): void {
    zoom = this.clamp(zoom)
    this.set(zoom, new Point(screen.x - world.x * zoom, screen.y - world.y * zoom))
  }

  /** Reveal world bounds inside a local screen area, keeping the current zoom. */
  reveal(bounds: Rectangle, area: Rectangle, { padding = 24 } = {}): void {
    const delta = (start: number, length: number, low: number, span: number) => {
      if (span <= 0) return 0
      if (length >= span) {
        start += length / 2
        length = 0
      }
      const pad = Math.max(0, Math.min(padding, (span - length) / 2))
      if (start <= low) return low + pad - start
      if (start + length >= low + span) return low + span - pad - start - length
      return 0
    }
    const start = this.toScreen(bounds.x, bounds.y)
    const dx = delta(start.x, bounds.width * this.zoom, area.x, area.width)
    const dy = delta(start.y, bounds.height * this.zoom, area.y, area.height)
    if (dx || dy) this.panBy(new Point(dx, dy))
  }

  fit(bounds: Rectangle, area: Rectangle, { padding = 0, maxZoom = this.maxZoom } = {}): void {
    if (area.width <= 0 || area.height <= 0) return
    const width = Math.max(1, area.width - 2 * padding)
    const height = Math.max(1, area.height - 2 * padding)
    this.place(bounds.center, area.center, Math.min(maxZoom, width / bounds.width, height / bounds.height))
  }
}

/** Pack a world-to-screen transform into a column-major mat3 with Y up in clip space. */
export function clipMatrix(matrix: Matrix, width: number, height: number, out: Float32Array = new Float32Array(9)): Float32Array {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)) || out.length < 9) {
    throw new RangeError('Expected positive view dimensions and room for a mat3')
  }
  const x = 2 / width
  const y = -2 / height
  out[0] = matrix.a * x
  out[1] = matrix.b * y
  out[2] = 0
  out[3] = matrix.c * x
  out[4] = matrix.d * y
  out[5] = 0
  out[6] = matrix.tx * x - 1
  out[7] = matrix.ty * y + 1
  out[8] = 1
  return out
}

export { CameraControls, type CameraControlsOptions } from './camera_controls.js'
export { AutoPan, AutoPanController, type AutoPanOptions, type AutoPanBounds, type AutoPanControllerOptions } from './auto_pan.js'
export * from './scrollbars.js'
export { HandTool, type HandToolOptions } from './hand_tool.js'
