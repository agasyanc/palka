import { Matrix, Point, type Rectangle } from 'palka/geometry'
import { Registry } from 'palka/registry'
import { Watcher } from 'palka/events'

export interface SceneNodeLike {
  readonly id: string
  readonly parent: SceneNodeLike | null
  readonly children: readonly SceneNodeLike[]
}

/** Walk up an acyclic parent chain, starting with the supplied node itself. */
export function findAncestor<N extends { readonly parent: N | null }>(
  node: N | null, matches: (candidate: N) => boolean
): N | null {
  for (let current = node; current; current = current.parent) {
    if (matches(current)) return current
  }
  return null
}

interface Branch<N> { readonly children: readonly N[] }

export interface Traversal<N> {
  /** Visit children from last to first, before their parent. */
  reverse?: boolean
  /** Exclude this node and its whole subtree. */
  skip?: (node: N) => boolean
}

/** Depth first, including root. Reverse order is exactly the reverse of pre-order. */
export function* traverse<N extends Branch<N>>(root: N, { reverse, skip }: Traversal<N> = {}): IterableIterator<N> {
  if (skip?.(root)) return
  const stack = [{ node: root, index: 0 }]
  if (!reverse) yield root
  while (stack.length) {
    const frame = stack[stack.length - 1]
    const children = frame.node.children
    if (frame.index >= children.length) {
      stack.pop()
      if (reverse) yield frame.node
      continue
    }
    const child = children[reverse ? children.length - 1 - frame.index : frame.index]
    frame.index++
    if (skip?.(child)) continue
    stack.push({ node: child, index: 0 })
    if (!reverse) yield child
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

  position = new Point()
  rotation = 0
  scale = new Point(1, 1)
  localMatrix = new Matrix()
  worldMatrix = new Matrix()
  dirtyTransform = true
  private parentMatrix?: Matrix
  private inverse?: Matrix
  protected cachedWorldBounds: Rectangle | null = null
  private cachedVisualBounds: Rectangle | null = null

  constructor(protected _id: string = crypto.randomUUID()) {
    super()
    this.watch(['update', 'preview'], () => this.invalidateBounds())
  }

  /** Apply a world-space displacement using the current parent frame. */
  translate(delta: Point, rounding = false): void {
    if (!rounding && delta.x === 0 && delta.y === 0) return
    const next = this.translatedPosition(this.position, delta, rounding)
    if (this.position.equals(next)) return
    this.position = next
    this.transformChanged()
  }

  /** Radians, optionally orbiting a world point in the parent's axes. */
  rotate(angle: number, origin?: Point): void {
    if (angle === 0) return
    this.rotateFrom(this.position, this.rotation, angle, origin)
    this.transformChanged()
  }

  scaleBy(factor: Point, origin?: Point): void {
    if (factor.x === 1 && factor.y === 1) return
    this.scaleFrom(this.position, this.scale, factor, origin)
    this.transformChanged()
  }

  protected transformChanged(): void {
    this.dirtyTransform = true
    this.invalidateBounds()
    this.fire('update', null)
  }

  translatedPosition(start: Point, delta: Point, rounding = false): Point {
    const parent = this.parent
    const next = parent ? parent.world_to_local(parent.local_to_world(start).add(delta)) : start.add(delta)
    return rounding ? next.rounded() : next
  }

  // A null angle or scale moves the origin only, keeping the node's orientation or size.
  rotateFrom(start: Point, rotation: number | null, angle: number, origin?: Point): void {
    const local = this.parent && this.parent.worldMatrix.determinant < 0 ? -angle : angle
    if (rotation !== null) this.rotation = rotation + local
    if (origin) this.position = start.rotate(local, this.parent?.world_to_local(origin) ?? origin)
  }

  scaleFrom(start: Point, scale: Point | null, factor: Point, origin?: Point): void {
    if (scale) this.scale = scale.multiply(factor)
    if (origin) {
      const pivot = this.parent?.world_to_local(origin) ?? origin
      this.position = pivot.add(start.subtract(pivot).multiply(factor))
    }
  }

  /** Compose translation, rotation in radians and signed scale, in that order. */
  protected composeTransform(position: Point, rotation: number, scale: Point, units = 1, minimum = 0): Matrix {
    const axis = (value: number) => Math.abs(value) < minimum ? (value < 0 ? -minimum : minimum) : value
    return Matrix.translation(position.x * units, position.y * units)
      .rotate(rotation).scale(axis(scale.x * units), axis(scale.y * units))
  }

  updateLocalMatrix(): void {
    this.localMatrix = this.composeTransform(this.position, this.rotation, this.scale)
  }

  /** Mark changed local transforms dirty, then update once from the top of the subtree. */
  updateWorldMatrix(parentWorld = this.parent?.worldMatrix, parentDirty = false): void {
    const changed = this.dirtyTransform || parentDirty || parentWorld !== this.parentMatrix
    if (this.dirtyTransform) this.updateLocalMatrix()
    if (changed) {
      this.worldMatrix = parentWorld ? parentWorld.multiply(this.localMatrix) : this.localMatrix.clone()
      this.parentMatrix = parentWorld
      this.inverse = undefined
      this.invalidateBounds()
      this.dirtyTransform = false
    }
    for (const child of this.children) child.updateWorldMatrix(this.worldMatrix, changed)
  }

  get invWorldMatrix(): Matrix { return this.inverse ??= this.worldMatrix.inverted() }
  local_to_world(point: Point): Point { return this.worldMatrix.transformPoint(point) }
  world_to_local(point: Point): Point {
    return this.worldMatrix.determinant === 0 ? point.copy() : this.invWorldMatrix.transformPoint(point)
  }
  world_to_local_rect(rect: Rectangle): Rectangle {
    return this.worldMatrix.determinant === 0 ? rect.copy() : this.invWorldMatrix.transformRectangle(rect)
  }

  get bbox(): Rectangle | null { return null }
  get visual_bbox(): Rectangle | null { return this.bbox }
  get hasCachedBounds(): boolean { return !this.dirtyTransform && this.cachedWorldBounds !== null }

  invalidateBounds(): void {
    this.cachedWorldBounds = this.cachedVisualBounds = null
  }

  get world_bbox(): Rectangle | null {
    if (this.dirtyTransform) this.invalidateBounds()
    return this.cachedWorldBounds ??= this.bbox?.transform(this.worldMatrix) ?? null
  }

  get world_visual_bbox(): Rectangle | null {
    if (this.dirtyTransform) this.invalidateBounds()
    return this.cachedVisualBounds ??= this.visual_bbox?.transform(this.worldMatrix) ?? null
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
      this.dirtyTransform = true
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

/** Opt in to ordered sibling runs. The nodes array is borrowed for this call only. */
export abstract class BatchRenderer<C, N extends object = SceneNodeLike> extends Renderer<C, N> {
  abstract canBatch(context: C, node: N): boolean
  abstract renderBatch(context: C, nodes: readonly N[]): void
}

/** The query defines the coordinate system and tolerance. Null means a miss. */
export abstract class HitTester<Query, Node extends object = SceneNodeLike, Hit = Node> {
  abstract test(query: Query, node: Node): Hit | null
}


/** A scene owns its hit testers. Each rendering backend maintains its own handlers. */
export class Scene<
  N extends SceneNode & Branch<N> = SceneNode,
  Root extends N = N,
  Query = unknown,
  Hit = N
> extends Watcher {
  readonly hitTesters = new Registry<HitTester<Query, N, Hit>, N>()
  private readonly disconnect: () => void

  constructor(readonly root: Root) {
    super()
    this.disconnect = root.watch('update', () => this.fire('update'))
  }

  add(node: N, silent = false): void { this.root.add(node, silent) }
  remove(node: N, silent = false): void { this.root.remove(node, silent) }

  find(matches: (node: N) => boolean, options?: Traversal<N>): N | null {
    for (const node of traverse<N>(this.root, options)) if (matches(node)) return node
    return null
  }

  /** Search one level, from front to back. Return the first non-null result. */
  findChild<Result = N>(parent: N, test: (node: N) => Result | null): Result | null {
    const children: readonly N[] = parent.children
    for (let i = children.length - 1; i >= 0; i--) {
      const result = test(children[i])
      if (result !== null) return result
    }
    return null
  }

  dispose(): void {
    this.disconnect()
    this.hitTesters.clear()
  }
}
