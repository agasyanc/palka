import type { MatrixData } from 'palka/geometry'
import type { SurfaceMetrics } from './surface.js'

/** Prepare an existing 2D context. The caller owns layout, scheduling and drawing. */
export class CanvasSurface<C extends CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D = CanvasRenderingContext2D> {
  private sx = 1
  private sy = 1

  constructor(readonly context: C) {}

  /** Assigning even the same buffer size erases the canvas and resets its state. */
  resize(size: SurfaceMetrics, { css = true } = {}): void {
    const { canvas } = this.context
    if (canvas.width !== size.pixelWidth) canvas.width = size.pixelWidth
    if (canvas.height !== size.pixelHeight) canvas.height = size.pixelHeight
    if (css && 'style' in canvas) {
      canvas.style.width = size.width + 'px'
      canvas.style.height = size.height + 'px'
    }
    this.sx = size.pixelRatioX
    this.sy = size.pixelRatioY
  }

  /** Clear in buffer coordinates, then map world to logical to buffer coordinates. */
  beginFrame(matrix?: MatrixData, background?: string): C {
    const ctx = this.context
    const { width, height } = ctx.canvas
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.beginPath()
    ctx.clearRect(0, 0, width, height)
    if (background !== undefined) {
      ctx.fillStyle = background
      ctx.fillRect(0, 0, width, height)
    }
    const { sx, sy } = this
    if (matrix) {
      ctx.setTransform(matrix.a * sx, matrix.b * sy, matrix.c * sx, matrix.d * sy, matrix.tx * sx, matrix.ty * sy)
    } else {
      ctx.setTransform(sx, 0, 0, sy, 0, 0)
    }
    return ctx
  }
}
