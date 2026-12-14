import { Registry, type ClassKey } from 'palka/registry'
import type { BatchRenderer, Renderer, SceneNode } from './scene.js'
import type { Matrix, Rectangle } from 'palka/geometry'

export { RenderCache } from './render_cache.js'

/** One logical view shared by render passes, independent of backing resolution. */
export interface RenderView {
  /** World to logical screen coordinates. */
  readonly matrix: Matrix
  /** Visible world bounds, or null for an unbounded pass. */
  readonly rect: Rectangle | null
  readonly zoom: number
  readonly width: number
  readonly height: number
}

/** Optional base for view-aware renderers. Each pass owns its target and resources. */
export interface RenderContext {
  readonly view: RenderView
}

interface Branch<N> {
  readonly children: readonly N[]
  readonly visible?: boolean
}

export interface RenderOptions<C, N> {
  /** Additional per-view test. A miss excludes the entire branch. */
  visible?(context: C, node: N): boolean
  /** Approve bypassing a custom renderNode for a batchable leaf. */
  canBatch?(context: C, node: N): boolean
  /** Replace the default draw-then-children order for a visible node. */
  renderNode?(context: C, node: N): void
}

function supportsBatch<C, N extends object>(handler: Renderer<C, N> | undefined): handler is BatchRenderer<C, N> {
  return !!handler && 'renderBatch' in handler && typeof handler.renderBatch === 'function' &&
    'canBatch' in handler && typeof handler.canBatch === 'function'
}

/** One registry per pipeline. Context and traversal state belong to the current call. */
export class RenderPipeline<C, N extends Branch<N> = SceneNode, H extends Renderer<C, N> = Renderer<C, N>> {
  readonly renderers = new Registry<H, N>()

  constructor(private readonly options: RenderOptions<C, N> = {}) {}

  register<T extends N>(type: ClassKey<T>, handler: H & Renderer<C, T>): () => void {
    return this.renderers.register(type, handler)
  }

  registerDefault<T extends N>(type: ClassKey<T>, handler: H & Renderer<C, T>): void {
    this.renderers.registerDefault(type, handler)
  }

  readonly resolve = (node: N): H | undefined => this.renderers.resolve(node)

  /** Visit a subtree. A group without a handler still contributes its children. */
  render(context: C, node: N): void {
    if (!this.visible(context, node)) return
    this.renderNode(context, node)
  }

  protected renderNode(context: C, node: N): void {
    if (this.options.renderNode) {
      this.options.renderNode(context, node)
      return
    }
    this.draw(context, node)
    this.renderChildren(context, node)
  }

  /** Dispatch just this node, without filtering or descending. */
  draw(context: C, node: N): H | undefined {
    const handler = this.resolve(node)
    handler?.render(context, node)
    return handler
  }

  renderChildren(context: C, node: N): void {
    if (node.children.length) this.renderSiblings(context, node.children)
  }

  private visible(context: C, node: N): boolean {
    return node.visible !== false && (!this.options.visible || this.options.visible(context, node))
  }

  protected canBatch(context: C, node: N, _handler: BatchRenderer<C, N>): boolean {
    return this.options.canBatch?.(context, node) ?? !this.options.renderNode
  }

  protected renderBatch(context: C, handler: BatchRenderer<C, N>, nodes: readonly N[]): void {
    handler.renderBatch(context, nodes)
  }

  /** Render a range of siblings in their parent's context. Never sort or cross a branch. */
  renderSiblings(context: C, nodes: readonly N[], start = 0, end = nodes.length): void {
    let pending: BatchRenderer<C, N> | undefined
    let run: N[] | undefined
    const flush = () => {
      if (!pending || !run) return
      if (run.length === 1) this.renderNode(context, run[0])
      else this.renderBatch(context, pending, run)
      run.length = 0
      pending = undefined
    }
    for (let i = start; i < end; i++) {
      const node = nodes[i]
      if (!this.visible(context, node)) continue
      const handler = node.children.length === 0 ? this.resolve(node) : undefined
      if (supportsBatch<C, N>(handler) && this.canBatch(context, node, handler) && handler.canBatch(context, node)) {
        if (pending !== handler) flush()
        pending = handler
        run ??= []
        run.push(node)
      } else {
        flush()
        this.renderNode(context, node)
      }
    }
    flush()
  }
}
