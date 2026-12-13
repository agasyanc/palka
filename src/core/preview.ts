import { Point } from 'palka/geometry'
import type { SceneNode } from 'palka/scene'

type Transform = Readonly<Pick<SceneNode, 'position' | 'rotation' | 'scale'>>
export interface TransformLocks {
  readonly lockedPosition?: boolean
  readonly lockedRotation?: boolean
  readonly lockedScale?: boolean
}

const active = new WeakMap<SceneNode, TransformFrame>()

/** One target of a gesture. A supplied history snapshot is borrowed only while it matches. */
export class TransformFrame<N extends SceneNode = SceneNode> {
  readonly start: Transform

  static current(node: SceneNode) { return active.get(node) }

  constructor(readonly node: N, initial?: Transform, private readonly locks: TransformLocks = {}) {
    if (active.has(node)) throw new Error('Node already in preview')
    const { position, rotation, scale } = node
    const reuse = initial && position.equals(initial.position) && rotation === initial.rotation && scale.equals(initial.scale)
    this.start = {
      position: Object.freeze(reuse ? initial.position : position.copy()), rotation,
      scale: Object.freeze(reuse ? initial.scale : scale.copy())
    }
    active.set(node, this)
  }

  get active() { return active.get(this.node) === this }

  translate(delta: Point, rounding = false) {
    if (!this.active || this.locks.lockedPosition) return
    this.node.position = this.node.translatedPosition(this.start.position, delta, rounding)
    this.update()
  }

  // A locked angle or size still allows orbiting a world pivot.
  rotate(angle: number, origin?: Point, rounding = false) {
    if (this.locks.lockedPosition) origin = undefined
    if (!this.active || (this.locks.lockedRotation && !origin)) return
    this.node.rotateFrom(this.start.position, this.locks.lockedRotation ? null : this.start.rotation, angle, origin)
    this.update(!!origin && rounding)
  }

  scale(factor: Point, origin?: Point, rounding = false) {
    if (this.locks.lockedPosition) origin = undefined
    if (!this.active || (this.locks.lockedScale && !origin)) return
    this.node.scaleFrom(this.start.position, this.locks.lockedScale ? null : this.start.scale, factor, origin)
    this.update(!!origin && rounding)
  }

  mirror(horizontal: boolean, origin: Point, rounding = false) {
    if (!this.active) return
    if (!this.locks.lockedRotation && !this.locks.lockedScale) this.node.rotation = -this.start.rotation
    this.scale(horizontal ? new Point(-1, 1) : new Point(1, -1), origin, rounding)
  }

  // Shear the origin in world space (y down). Stretch x first around pivotX.
  skew(shear: number, origin: Point, rounding = false, shearY = 0, stretch = 1, pivotX = origin.x) {
    if (!this.active || this.locks.lockedPosition) return
    const parent = this.node.parent
    const p = parent ? parent.local_to_world(this.start.position) : this.start.position
    const moved = new Point(pivotX + (p.x - pivotX) * stretch + shear * (origin.y - p.y), p.y - shearY * (p.x - origin.x))
    this.node.position = parent ? parent.world_to_local(moved) : moved
    this.update(rounding)
  }

  private update(rounding = false) {
    if (rounding) this.node.position = this.node.position.rounded()
    this.node.dirtyTransform = true
    this.node.invalidateBounds()
    this.updated()
  }

  protected updated() { this.node.fire('preview') }

  protected changed() {
    const { position, rotation, scale } = this.start
    return !this.node.position.equals(position) || this.node.rotation !== rotation || !this.node.scale.equals(scale)
  }

  protected release() { active.delete(this.node) }

  commit() {
    if (!this.active) return
    let changed: boolean
    try { changed = this.changed() } finally { this.release() }
    this.committed(changed)
  }

  protected committed(changed: boolean) { if (changed) this.node.fire('update', null) }

  cancel() {
    if (!this.active) return
    try { this.restore() } finally { this.release() }
    this.cancelled()
  }

  protected restore() {
    this.node.position = this.start.position.copy()
    this.node.rotation = this.start.rotation
    this.node.scale = this.start.scale.copy()
    this.update()
  }

  protected cancelled() {}
}

/** A fixed set of targets. The factory can bind model-specific frames. */
export class TransformPreview<N extends SceneNode = SceneNode> {
  readonly nodes: N[]
  private readonly frames: TransformFrame<N>[] = []

  constructor(nodes: readonly N[], create: (node: N) => TransformFrame<N> | undefined = node => new TransformFrame(node)) {
    this.nodes = [...new Set(nodes)]
    if (this.nodes.some(node => active.has(node))) throw new Error('Node already in preview')
    try {
      for (const node of this.nodes) {
        const frame = create(node)
        if (frame) this.frames.push(frame)
      }
    } catch (error) {
      this.cancel()
      throw error
    }
  }

  translate(delta: Point, rounding = false) { for (const frame of this.frames) frame.translate(delta, rounding) }
  rotate(angle: number, origin?: Point, rounding = false) { for (const frame of this.frames) frame.rotate(angle, origin, rounding) }
  scale(factor: Point, origin?: Point, rounding = false) { for (const frame of this.frames) frame.scale(factor, origin, rounding) }
  mirror(horizontal: boolean, origin: Point, rounding = false) { for (const frame of this.frames) frame.mirror(horizontal, origin, rounding) }
  skew(shear: number, origin: Point, rounding = false, shearY = 0, stretch = 1, pivotX = origin.x) {
    for (const frame of this.frames) frame.skew(shear, origin, rounding, shearY, stretch, pivotX)
  }
  commit() { this.finish('commit') }
  cancel() { this.finish('cancel') }

  protected finish(action: 'commit' | 'cancel') {
    const errors: unknown[] = []
    for (const frame of this.frames.splice(0)) {
      try { frame[action]() } catch (error) { errors.push(error) }
    }
    if (errors.length) throw errors[0]
  }
}
