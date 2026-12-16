import type { Rectangle } from 'palka/geometry'
import type { CameraControls } from './camera_controls.js'

type Position = { screenX: number, screenY: number }

export interface HandToolOptions {
  /** Fit world bounds into the host's available area. */
  fit(bounds: Rectangle): void
  /** Invalidate cursor and zoom-box overlays. The camera publishes view changes. */
  update?(tool: HandTool): void
  zoomFactor?: number
}

/** Navigation in logical screen coordinates. The host chooses key bindings. */
export class HandTool {
  readonly name = 'hand'
  private zoom = false
  private reverse = false
  private readonly factor: number

  constructor(private readonly controls: CameraControls, private readonly options: HandToolOptions) {
    this.factor = options.zoomFactor ?? 1.5
    if (!Number.isFinite(this.factor) || this.factor <= 1) throw new RangeError('Expected zoom factor above one')
  }

  get cursor(): 'grab' | 'grabbing' | 'zoom-in' | 'zoom-out' {
    const mode = this.controls.mode
    if (mode === 'pan') return 'grabbing'
    if (mode === 'zoom' || this.zoom) return this.reverse ? 'zoom-out' : 'zoom-in'
    return 'grab'
  }

  get zoomBox(): Rectangle | null { return this.controls.zoomBox }

  setZoom(enabled: boolean, reverse = false): void {
    const previous = this.cursor
    this.zoom = enabled
    this.reverse = reverse
    if (previous !== this.cursor) this.options.update?.(this)
  }

  pointerdown(input: Position): void {
    this.controls.begin(this.zoom ? 'zoom' : 'pan', input)
    this.options.update?.(this)
  }

  pointerdrag(input: Position): void {
    this.controls.move(input)
    if (this.controls.mode === 'zoom') this.options.update?.(this)
  }

  pointerup(input: Position): void {
    if (!this.controls.mode) return
    const box = this.controls.end(input, this.reverse ? 1 / this.factor : this.factor)
    if (box) this.options.fit(box)
    this.options.update?.(this)
  }

  cancel(): boolean {
    if (!this.controls.cancel()) return false
    this.options.update?.(this)
    return true
  }

  deactivate(): void {
    const wasZooming = this.zoom
    this.zoom = this.reverse = false
    if (this.controls.cancel() || wasZooming) this.options.update?.(this)
  }
}
