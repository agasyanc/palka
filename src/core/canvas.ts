import { RenderCache } from './render_cache.js'
import type { MatrixData, PathSource } from 'palka/geometry'
import type { SurfaceMetrics } from './surface.js'
import type { RenderContext } from 'palka/rendering'

export type { SurfaceMetrics } from './surface.js'

/** Cached local geometry is shared by readers. Copy it before appending commands. */
export class CanvasPathCache<S extends PathSource = PathSource> {
  private readonly paths: RenderCache<S, Path2D>

  constructor(versionOf: (source: S) => number) {
    this.paths = new RenderCache(versionOf, source => {
      const path = new Path2D()
      source.writeTo(path)
      return path
    })
  }

  get(source: S): Path2D { return this.paths.get(source) }
  delete(source: S): boolean { return this.paths.delete(source) }
  clear(): void { this.paths.clear() }
}

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export interface CanvasRenderContext<C extends Context2D = CanvasRenderingContext2D> extends RenderContext {
  readonly ctx: C
  readonly surface: Readonly<SurfaceMetrics>
}

/** Logical length of the local X basis, including rotation and non-square buffer scaling. */
export function canvasScale(matrix: Pick<MatrixData, 'a' | 'b'>, surface?: Readonly<SurfaceMetrics>): number {
  const x = matrix.a / (surface?.pixelRatioX ?? 1)
  const y = matrix.b / (surface?.pixelRatioY ?? 1)
  return Math.sqrt(x * x + y * y)
}

/** Prepare an existing 2D context. The caller owns layout, scheduling and drawing. */
export class CanvasSurface<C extends Context2D = CanvasRenderingContext2D> {
  private size: Readonly<SurfaceMetrics>

  constructor(readonly context: C) {
    const { width, height } = context.canvas
    this.size = Object.freeze({ width, height, pixelWidth: width, pixelHeight: height, pixelRatioX: 1, pixelRatioY: 1 })
  }

  get metrics(): Readonly<SurfaceMetrics> { return this.size }

  /** Assigning even the same buffer size erases the canvas and resets its state. */
  resize(size: SurfaceMetrics, { css = true } = {}): void {
    const { canvas } = this.context
    if (canvas.width !== size.pixelWidth) canvas.width = size.pixelWidth
    if (canvas.height !== size.pixelHeight) canvas.height = size.pixelHeight
    if (css && 'style' in canvas) {
      canvas.style.width = size.width + 'px'
      canvas.style.height = size.height + 'px'
    }
    this.size = Object.freeze({ ...size })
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
    const { pixelRatioX: sx, pixelRatioY: sy } = this.size
    if (matrix) {
      ctx.setTransform(matrix.a * sx, matrix.b * sy, matrix.c * sx, matrix.d * sy, matrix.tx * sx, matrix.ty * sy)
    } else {
      ctx.setTransform(sx, 0, 0, sy, 0, 0)
    }
    return ctx
  }
}
