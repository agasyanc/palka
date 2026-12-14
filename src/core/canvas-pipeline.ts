import { RenderPipeline, type RenderOptions } from 'palka/rendering'
import type { MatrixData } from 'palka/geometry'
import type { BatchRenderer, Renderer, SceneNode } from './scene.js'

interface CanvasBranch<N> {
  readonly children: readonly N[]
  readonly visible?: boolean
  readonly localMatrix: MatrixData
}

interface CanvasContext {
  readonly ctx: Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'transform' | 'globalAlpha'>
}

/** Opt in only when renderBatch applies each leaf's local matrix itself. */
export interface LocalBatch {
  readonly batchTransforms: 'local'
}

/** Share parent styles while isolating each draw in its own local coordinates. */
export function forEachLocal<N extends { readonly localMatrix: MatrixData }>(
  ctx: CanvasContext['ctx'], nodes: readonly N[], draw: (node: N) => void
): void {
  for (const node of nodes) {
    const m = node.localMatrix
    ctx.save()
    try {
      ctx.transform(m.a, m.b, m.c, m.d, m.tx, m.ty)
      draw(node)
    } finally {
      ctx.restore()
    }
  }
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

  protected override canBatch(context: C, node: N, handler: BatchRenderer<C, N> & Partial<LocalBatch>): boolean {
    if (this.opacity || !super.canBatch(context, node, handler)) return false
    if (handler.batchTransforms === 'local') return true
    const m = node.localMatrix
    return m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.tx === 0 && m.ty === 0
  }

  protected override renderBatch(context: C, handler: BatchRenderer<C, N>, nodes: readonly N[]): void {
    context.ctx.save()
    try {
      super.renderBatch(context, handler, nodes)
    } finally {
      context.ctx.restore()
    }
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
