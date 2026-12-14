import { Registry, type ClassKey } from 'palka/registry'
import type { Renderer, SceneNode } from './scene.js'
import type { Matrix, Rectangle } from 'palka/geometry'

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
  /** Replace the default draw-then-children order for a visible node. */
  renderNode?(context: C, node: N): void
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
    if (node.visible === false || (this.options.visible && !this.options.visible(context, node))) return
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
    const children = node.children
    for (let i = 0; i < children.length; i++) this.render(context, children[i])
  }
}
