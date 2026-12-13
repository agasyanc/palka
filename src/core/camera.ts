import { Watcher } from 'palka/events'
import { Point, Rectangle } from 'palka/geometry'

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

  fit(bounds: Rectangle, area: Rectangle, { padding = 0, maxZoom = this.maxZoom } = {}): void {
    if (area.width <= 0 || area.height <= 0) return
    const width = Math.max(1, area.width - 2 * padding)
    const height = Math.max(1, area.height - 2 * padding)
    this.place(bounds.center, area.center, Math.min(maxZoom, width / bounds.width, height / bounds.height))
  }
}
