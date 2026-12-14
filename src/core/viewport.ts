import type { RenderView } from 'palka/rendering'
import { Camera } from 'palka/camera'
import { Watcher } from 'palka/events'
import { Point, Rectangle } from 'palka/geometry'

export interface ViewportOptions {
  camera?: Camera
  width?: number
  height?: number
}

export interface FitOptions {
  /** Destination rectangle in local screen units. Defaults to the whole view. */
  area?: Rectangle
  padding?: number
  maxZoom?: number
  /** World extent substituted for a zero-width or zero-height axis. */
  emptyExtent?: number
}

function checkSize(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) {
    throw new RangeError('Expected finite, non-negative viewport dimensions')
  }
}

/** A camera and a logical viewing area. The host owns rendering and input. */
export class Viewport extends Watcher {
  readonly camera: Camera
  private w: number
  private h: number
  private disconnect?: () => void

  constructor({ camera = new Camera(), width = 0, height = 0 }: ViewportOptions = {}) {
    super()
    checkSize(width, height)
    this.camera = camera
    this.w = width
    this.h = height
    this.disconnect = camera.watch('change', () => this.changed('camera'))
  }

  get width(): number { return this.w }
  get height(): number { return this.h }
  get zoom(): number { return this.camera.zoom }
  get pan(): Point { return this.camera.pan }
  get rect(): Rectangle { return this.camera.visibleRect(this.w, this.h) }

  /** Capture once per logical view, before drawing any of its layers. */
  renderView(): RenderView {
    return Object.freeze({
      matrix: Object.freeze(this.camera.matrix),
      rect: Object.freeze(this.rect),
      zoom: this.zoom,
      width: this.width,
      height: this.height
    })
  }

  resize(width: number, height: number): void {
    if (!this.disconnect || (this.w === width && this.h === height)) return
    checkSize(width, height)
    this.w = width
    this.h = height
    this.fire('resize', this)
    this.changed('resize')
  }

  private changed(reason: 'resize' | 'camera'): void {
    if (this.disconnect) this.fire('change', this, reason)
  }

  toWorld(x: number, y: number): Point { return this.camera.toWorld(x, y) }
  toScreen(x: number, y: number): Point { return this.camera.toScreen(x, y) }

  center(point: Point, zoom = this.zoom): void {
    this.camera.place(point, new Point(this.w / 2, this.h / 2), zoom)
  }

  fit(bounds: Rectangle, {
    area = new Rectangle(0, 0, this.w, this.h), padding, maxZoom, emptyExtent = 0
  }: FitOptions = {}): void {
    if (area.width <= 0 || area.height <= 0) return
    if (!bounds.width || !bounds.height) {
      if (!Number.isFinite(emptyExtent) || emptyExtent < 0) throw new RangeError('Invalid empty extent')
      const width = bounds.width || emptyExtent
      const height = bounds.height || emptyExtent
      const center = bounds.center
      if (!width && !height) {
        this.camera.place(center, area.center, Math.min(this.zoom, maxZoom ?? this.zoom))
        return
      }
      bounds = new Rectangle(center.x - width / 2, center.y - height / 2, width, height)
    }
    this.camera.fit(bounds, area, { padding, maxZoom })
  }

  /** Release this view's subscription without affecting other users of the camera. */
  destroy(): void {
    this.disconnect?.()
    this.disconnect = undefined
  }
}
