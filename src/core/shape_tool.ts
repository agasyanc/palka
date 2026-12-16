import { Point, Rectangle } from 'palka/geometry'

export interface ShapeInput {
  worldX: number
  worldY: number
  screenX: number
  screenY: number
}

export interface ShapeToolOptions {
  /** Logical screen pixels. */
  threshold?: number
  /** Side length in world units for a click. */
  clickSize?: number
}

/** A drag defines world bounds. The host chooses the geometry and how to store it. */
export class ShapeTool<T> {
  private anchor: Point | null = null
  private press: Point | null = null
  private end: Point | null = null
  private equal = false
  private center = false
  private current: T | null = null
  private readonly threshold: number
  private readonly size: number

  constructor(readonly name: string, private readonly create: (bounds: Rectangle) => T,
    options: ShapeToolOptions = {}) {
    this.threshold = options.threshold ?? 4
    this.size = options.clickSize ?? 100
    if (!Number.isFinite(this.threshold) || this.threshold < 0) throw new RangeError('Invalid drag threshold')
    if (!Number.isFinite(this.size) || this.size <= 0) throw new RangeError('Invalid click size')
  }

  get start(): Point | null { return this.anchor }
  get dragging(): boolean { return this.end !== null }
  get centered(): boolean { return this.center }
  get preview(): T | null { return this.current }

  pointerdown(input: ShapeInput): void {
    this.anchor = new Point(input.worldX, input.worldY)
    this.press = new Point(input.screenX, input.screenY)
    this.end = null
    const half = this.size / 2
    this.current = this.create(new Rectangle(input.worldX - half, input.worldY - half, this.size, this.size))
  }

  pointerdrag(input: ShapeInput): void {
    if (!this.press) return
    if (!this.end && Math.hypot(input.screenX - this.press.x, input.screenY - this.press.y) <= this.threshold) return
    this.end = new Point(input.worldX, input.worldY)
    this.rebuild()
  }

  /** Recompute from the original drag even when the pointer is stationary. */
  setConstraints(equal: boolean, centered: boolean): void {
    if (this.equal === equal && this.center === centered) return
    this.equal = equal
    this.center = centered
    this.rebuild()
  }

  private rebuild(): void {
    if (!this.anchor || !this.end) return
    const { x, y } = this.anchor
    let w = this.end.x - x
    let h = this.end.y - y
    if (this.equal) {
      const side = Math.max(Math.abs(w), Math.abs(h))
      w = w < 0 ? -side : side
      h = h < 0 ? -side : side
    }
    this.current = this.create(this.center
      ? new Rectangle(x - w, y - h, 2 * w, 2 * h)
      : new Rectangle(x, y, w, h))
  }

  /** Consume exactly the displayed preview once. */
  pointerup(): T | null {
    const result = this.current
    this.cancel()
    return result
  }

  cancel(): boolean {
    const active = this.anchor !== null
    this.anchor = this.press = this.end = null
    this.current = null
    return active
  }

  deactivate(): void {
    this.cancel()
    this.equal = this.center = false
  }
}
