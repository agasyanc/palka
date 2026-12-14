import { RenderPipeline, type RenderOptions } from 'palka/rendering'
import type { MatrixData } from 'palka/geometry'
import type { Renderer, SceneNode } from './scene.js'

interface CanvasBranch<N> {
  readonly children: readonly N[]
  readonly visible?: boolean
  readonly localMatrix: MatrixData
}

interface CanvasContext {
  readonly ctx: Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'transform' | 'globalAlpha'>
}

export interface CanvasOptions<C, N> extends RenderOptions<C, N> {
  /** Multiplier for inherited alpha, in the range [0, 1]. */
  opacity?(context: C, node: N): number
}

/** Canvas 2D traversal with a local coordinate system per visible branch. */
export class CanvasPipeline<C extends CanvasContext = { ctx: CanvasRenderingContext2D }, N extends CanvasBranch<N> = SceneNode,
  H extends Renderer<C, N> = Renderer<C, N>> extends RenderPipeline<C, N, H> {
  private readonly opacity?: CanvasOptions<C, N>['opacity']

  constructor(options: CanvasOptions<C, N> = {}) {
    super(options)
    this.opacity = options.opacity
  }

  /** Subclasses can replay the branch with an alternate local transform. */
  protected renderNode(context: C, node: N, local = node.localMatrix, alpha = 1): void {
    const { ctx } = context
    ctx.save()
    try {
      if (this.opacity) alpha *= this.opacity(context, node)
      if (alpha !== 1) ctx.globalAlpha *= alpha
      ctx.transform(local.a, local.b, local.c, local.d, local.tx, local.ty)
      super.renderNode(context, node)
    } finally {
      ctx.restore()
    }
  }
}
