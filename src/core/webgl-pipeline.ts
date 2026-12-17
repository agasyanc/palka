import { RenderPipeline, type RenderContext, type RenderOptions, type RenderView } from 'palka/rendering'
import type { Matrix, MatrixData } from 'palka/geometry'
import type { BatchRenderer, Renderer, SceneNode } from './scene.js'
import type { SurfaceMetrics, WebGLDevice } from './webgl.js'

import { acceptsTransform, type LocalBatch } from './local-batch.js'
export type { LocalBatch } from './local-batch.js'

interface Branch<N> {
  readonly children: readonly N[]
  readonly visible?: boolean
  readonly localMatrix: MatrixData
}

/** Traversal borrows these two fields. Seed matrix with the world-to-screen transform. */
export interface WebGLTransform {
  matrix: Matrix
  opacity: number
}

export class WebGLRenderContext implements RenderContext, WebGLTransform {
  matrix: Matrix
  opacity = 1

  constructor(readonly device: WebGLDevice, readonly view: RenderView, readonly surface: Readonly<SurfaceMetrics>) {
    this.matrix = view.matrix
  }
}

export interface WebGLOptions<C, N> extends RenderOptions<C, N> {
  /** Per-draw multiplier inherited by descendants, in [0, 1]. */
  opacity?(context: C, node: N): number
}

/** Ordered local transforms for WebGL passes. The host chooses the framebuffer and GL state. */
export class WebGLPipeline<C extends WebGLTransform = WebGLRenderContext, N extends Branch<N> = SceneNode,
  H extends Renderer<C,N> = Renderer<C,N>> extends RenderPipeline<C,N,H> {
  private readonly opacity?: WebGLOptions<C,N>['opacity']

  constructor(options: WebGLOptions<C,N> = {}) {
    super(options)
    this.opacity = options.opacity
  }

  protected override canBatch(context: C, node: N, handler: BatchRenderer<C,N> & Partial<LocalBatch>): boolean {
    if (this.opacity || !super.canBatch(context, node, handler)) return false
    return acceptsTransform(handler, node.localMatrix)
  }

  protected override renderNode(context: C, node: N, local = node.localMatrix, alpha = 1): void {
    const { matrix, opacity } = context
    try {
      if (this.opacity) alpha *= this.opacity(context, node)
      context.matrix = matrix.multiply(local)
      context.opacity = opacity * alpha
      super.renderNode(context, node)
    } finally {
      context.matrix = matrix
      context.opacity = opacity
    }
  }
}
