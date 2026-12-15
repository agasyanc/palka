import { Point, Rectangle } from 'palka/geometry'
import type { Camera } from './camera.js'

export interface ScrollbarOptions {
  /** Track length and minimum thumb length in local screen units. */
  track: number
  minThumb?: number
  /** View size, total extent and view offset from the extent's start, in the same units. */
  view: number
  extent: number
  offset: number
}

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))

/** One axis. The result also maps screen deltas to document units via range / travel. */
export function scrollbarGeometry({ track, view, extent, offset, minThumb = 30 }: ScrollbarOptions) {
  if (!Number.isFinite(offset) || ![track, view, extent, minThumb].every(nonNegative)) {
    throw new RangeError('Expected finite scrollbar coordinates and non-negative sizes')
  }
  const range = Math.max(0, extent - view)
  const length = range ? Math.min(track, Math.max(minThumb, track * (view / extent))) : track
  const travel = track - length
  const start = range ? travel * clamp(offset / range, 1) : 0
  return { start, length, travel, range }
}

function nonNegative(value: number) { return Number.isFinite(value) && value >= 0 }

export type ScrollbarAxis = 'horizontal' | 'vertical'
export interface ScrollbarGeometry {
  readonly track: Rectangle
  readonly thumb: Rectangle
}

export interface ScrollbarsOptions {
  camera: Camera
  /** Content bounds in world coordinates. Call invalidate() when the content changes. */
  bounds: () => Rectangle | null
  padding?: number
  margin?: number
  corner?: number
  thickness?: number
  hoverThickness?: number
  hitSize?: number
  minThumb?: number
  /** Request a repaint when hover or drag state changes. */
  onChange?: () => void
}

interface AxisLayout extends ScrollbarGeometry {
  needed: boolean
  travel: number
  range: number
}

interface Drag {
  axis: ScrollbarAxis
  bounds: Rectangle
  zoom: number
  pan: Point
  pointer: number
  start: number
  travel: number
  range: number
}

type Position = { x: number, y: number }

/** Overlay scrollbars for a freely pannable camera. No scene, DOM or renderer dependency. */
export class Scrollbars {
  private readonly camera: Camera
  private readonly style: Required<Omit<ScrollbarsOptions, 'camera' | 'bounds' | 'onChange'>>
  private width = 0
  private height = 0
  private content?: Rectangle
  private view?: Rectangle
  private extent?: Rectangle
  private pan?: Point
  private zoom = 0
  private horizontal?: AxisLayout
  private vertical?: AxisLayout
  private hover: ScrollbarAxis | null = null
  private drag?: Drag

  constructor(private readonly options: ScrollbarsOptions) {
    this.camera = options.camera
    const { padding = 0, margin = 6, corner = 12, thickness = 6, hoverThickness = 10,
      hitSize = hoverThickness, minThumb = 30 } = options
    if (![padding, margin, corner, thickness, hoverThickness, hitSize, minThumb].every(nonNegative)) {
      throw new RangeError('Expected finite non-negative scrollbar sizes')
    }
    this.style = { padding, margin, corner, thickness, hoverThickness, hitSize, minThumb }
  }

  get active() { return this.drag?.axis ?? null }
  get hovered() { return this.hover }

  resize(width: number, height: number) {
    if (!nonNegative(width) || !nonNegative(height)) throw new RangeError('Invalid viewport size')
    if (width === this.width && height === this.height) return
    this.width = width
    this.height = height
    this.view = undefined
    if (!this.pointerup()) this.pointerleave()
  }

  invalidate() {
    this.content = undefined
    this.view = undefined
  }

  private refresh() {
    const { pan, zoom } = this.camera
    if (this.view && this.pan === pan && this.zoom === zoom) return
    this.pan = pan
    this.zoom = zoom
    const view = this.view = this.camera.visibleRect(this.width, this.height)
    const content = this.content ??= this.options.bounds()?.copy() ?? Rectangle.ZERO
    this.extent = this.drag?.bounds ?? Object.freeze(
      (content.is_zero ? view : content.expand(view)).expanded(this.style.padding / zoom)
    )
    this.horizontal = this.vertical = undefined
  }

  bounds(): Rectangle {
    this.refresh()
    return this.extent!
  }

  private layout(axis: ScrollbarAxis): AxisLayout {
    const bounds = this.bounds()
    const cached = this[axis]
    if (cached) return cached
    const view = this.view!, content = this.content!
    const h = axis === 'horizontal'
    const { margin, corner, thickness, hoverThickness, minThumb } = this.style
    const track = Math.max(0, (h ? this.width : this.height) - 2 * margin - corner)
    const across = h ? this.height : this.width
    const size = Math.min(Math.max(0, across - margin), this.hover === axis || this.active === axis ? hoverThickness : thickness)
    const edge = Math.max(0, across - margin - size)
    const box = (start: number, length: number) => h
      ? new Rectangle(margin + start, edge, length, size)
      : new Rectangle(edge, margin + start, size, length)
    const { start, length, travel, range } = scrollbarGeometry({
      track, minThumb, view: h ? view.width : view.height, extent: h ? bounds.width : bounds.height,
      offset: h ? view.x - bounds.x : view.y - bounds.y
    })
    const outside = h ? content.left < view.left || content.right > view.right
      : content.top < view.top || content.bottom > view.bottom
    const needed = size > 0 && travel > 0 && (this.active === axis || (!content.is_zero && outside))
    return this[axis] = Object.freeze({
      track: Object.freeze(box(0, track)), thumb: Object.freeze(box(start, length)), travel, range, needed
    })
  }

  needed(axis: ScrollbarAxis) { return this.layout(axis).needed }
  geometry(axis: ScrollbarAxis): ScrollbarGeometry { return this.layout(axis) }

  /** Reject interior points before asking the host for potentially expensive bounds. */
  hitTest({ x, y }: Position): ScrollbarAxis | null {
    const { margin, corner, hitSize, thickness, hoverThickness } = this.style
    const vertical = margin + Math.max(hitSize, this.hover === 'vertical' ? hoverThickness : thickness)
    const horizontal = margin + Math.max(hitSize, this.hover === 'horizontal' ? hoverThickness : thickness)
    if (x >= this.width - vertical && x <= this.width - margin &&
        y >= margin && y <= this.height - margin - corner && this.needed('vertical')) return 'vertical'
    if (y >= this.height - horizontal && y <= this.height - margin &&
        x >= margin && x <= this.width - margin - corner && this.needed('horizontal')) return 'horizontal'
    return null
  }

  pointerdown(point: Position): boolean {
    if (this.drag) return false
    const axis = this.hitTest(point)
    if (!axis) return false
    const { thumb, travel, range } = this.layout(axis)
    const horizontal = axis === 'horizontal'
    const pointer = horizontal ? point.x : point.y
    const length = horizontal ? thumb.width : thumb.height
    const offset = pointer - this.style.margin
    const thumbStart = (horizontal ? thumb.x : thumb.y) - this.style.margin
    const jump = offset < thumbStart || offset > thumbStart + length
    const start = jump ? clamp(offset - length / 2, travel) : thumbStart
    this.drag = { axis, bounds: this.bounds(), pan: this.camera.pan, zoom: this.camera.zoom,
      pointer, start, travel, range }
    this.stateChanged(axis)
    if (jump) this.pointermove(point)
    return true
  }

  pointermove(point: Position): boolean {
    const drag = this.drag
    if (!drag) {
      const hover = this.hitTest(point)
      if (hover !== this.hover) this.stateChanged(hover)
      return false
    }
    if (this.camera.zoom !== drag.zoom) return this.pointerup()
    const h = drag.axis === 'horizontal'
    const delta = (h ? point.x : point.y) - drag.pointer
    const ratio = clamp(drag.start + delta, drag.travel) / drag.travel
    const origin = (h ? drag.bounds.x : drag.bounds.y) + ratio * drag.range
    const pan = this.camera.pan
    this.camera.set(drag.zoom, h ? new Point(-origin * drag.zoom, pan.y) : new Point(pan.x, -origin * drag.zoom))
    return true
  }

  pointerleave() {
    if (this.hover) this.stateChanged(null)
  }

  pointerup(): boolean {
    if (!this.drag) return false
    this.drag = undefined
    this.view = undefined
    this.stateChanged(null)
    return true
  }

  cancel(): boolean {
    const drag = this.drag
    if (!drag) return false
    this.pointerup()
    if (this.camera.zoom === drag.zoom) this.camera.set(drag.zoom, drag.pan)
    return true
  }

  private stateChanged(hover: ScrollbarAxis | null) {
    this.hover = hover
    this.horizontal = this.vertical = undefined
    this.options.onChange?.()
  }
}
