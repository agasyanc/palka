import { Watcher } from 'palka/events'

export interface SceneNodeLike {
  readonly id: string
  readonly parent: SceneNodeLike | null
  readonly children: readonly SceneNodeLike[]
}

/** Depth-first pre-order, including the starting node. */
export function* traverse(root: SceneNodeLike): IterableIterator<SceneNodeLike> {
  const stack = [root]
  while (stack.length) {
    const node = stack.pop()!
    yield node
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i])
  }
}

export interface NodeChange {
  node: SceneNode
  parent: SceneNode | null
  previousParent: SceneNode | null
  index: number
  previousIndex: number
}

export class SceneNode extends Watcher implements SceneNodeLike {
  protected _children: SceneNode[] = []
  private childView?: readonly SceneNode[]
  private _parent: SceneNode | null = null
  private disconnectParent?: () => void

  constructor(protected _id: string = crypto.randomUUID()) {
    super()
  }

  get id(): string { return this._id }
  get parent(): SceneNode | null { return this._parent }
  get children(): readonly SceneNode[] {
    return this.childView ??= Object.freeze(this._children.slice())
  }

  /** Includes this node. */
  contains(node: SceneNode): boolean {
    for (let current: SceneNode | null = node; current; current = current.parent) {
      if (current === this) return true
    }
    return false
  }

  protected parentChanged(_previous: SceneNode | null): void {}

  // Derived model projections may link children without forwarding their updates.
  protected setParent(parent: SceneNode | null, forward = false): void {
    const previous = this._parent
    if (previous !== parent) {
      this.disconnectParent?.()
      this.disconnectParent = undefined
      this._parent = parent
      this.parentChanged(previous)
    }
    if (forward && parent && !this.disconnectParent) {
      this.disconnectParent = this.watch('update', () => parent.fire('update'))
    }
  }

  add(node: SceneNode, silent = false): void {
    this.place(node, this._children.length, silent)
  }

  /** Index is the final position after removal from any previous parent. */
  insertAt(index: number, node: SceneNode, silent = false): void {
    if (!Number.isInteger(index) || index < 0 || index > this._children.length) {
      throw new RangeError('Invalid child index')
    }
    this.place(node, index, silent)
  }

  private place(node: SceneNode, index: number, silent: boolean): void {
    if (node.contains(this)) throw new Error('A node cannot contain itself or an ancestor')
    const previousParent = node.parent
    const previousIndex = previousParent ? previousParent._children.indexOf(node) : -1
    if (previousParent === this && previousIndex >= 0) {
      index = Math.min(index, this._children.length - 1)
      if (previousIndex === index) return
    }
    if (previousParent && previousIndex >= 0) {
      previousParent._children.splice(previousIndex, 1)
      previousParent.childView = undefined
    }
    this.childView = undefined
    this._children.splice(index, 0, node)
    node.setParent(this, true)
    if (silent) return
    const change: NodeChange = { node, previousParent, previousIndex, parent: this, index }
    const event = previousParent ? 'node:move' : 'node:add'
    if (previousParent && previousParent !== this) {
      previousParent.fire(event, change)
      previousParent.fire('update')
    }
    this.fire(event, change)
    this.fire('update')
  }

  remove(node: SceneNode, silent = false): void {
    const previousIndex = this._children.indexOf(node)
    if (previousIndex < 0) return
    this._children.splice(previousIndex, 1)
    this.childView = undefined
    node.setParent(null)
    if (!silent) {
      const change: NodeChange = { node, previousParent: this, previousIndex, parent: null, index: -1 }
      this.fire('node:remove', change)
      this.fire('update')
    }
  }

  removeFromParent(): void {
    this.parent?.remove(this)
  }
}

/** One node per call. The host owns traversal and supplies the backend context. */
export abstract class Renderer<Context, Node extends object = SceneNodeLike, Output = void> {
  abstract render(context: Context, node: Node): Output
}

/** The query defines the coordinate system and tolerance. Null means a miss. */
export abstract class HitTester<Query, Node extends object = SceneNodeLike, Hit = Node> {
  abstract test(query: Query, node: Node): Hit | null
}
