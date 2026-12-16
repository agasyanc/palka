import { Watcher } from 'palka/events'
import type { Rectangle } from 'palka/geometry'
import type { SceneNode } from 'palka/scene'

interface SelectionItem {
  readonly selectable?: boolean
  readonly world_bbox?: Rectangle | null
  readonly hasCachedBounds?: boolean
  watch?(event: string, handler: () => void): () => void
}

/** Ordered by first inclusion. Re-selecting the same members preserves their order. */
export class Selection<N extends object = SceneNode> extends Watcher {
  private members: readonly N[] = Object.freeze([])
  private readonly subscriptions = new Map<N, (() => void) | undefined>()
  private bounds: Rectangle | null = null
  private boxes: (Rectangle | null)[] = []
  private version = 0

  constructor() {
    super()
    this.watch(['change', 'update', 'preview'], () => {
      this.invalidateBounds()
      this.version++
    })
  }

  get items(): readonly N[] { return this.members }
  get revision(): number { return this.version }
  isSelected(item: N): boolean { return this.subscriptions.has(item) }

  protected accepts(item: N): boolean { return (item as SelectionItem).selectable !== false }
  protected expand(item: N): readonly N[] { return [item] }
  protected boundsOf(item: N): Rectangle | null { return (item as SelectionItem).world_bbox ?? null }
  protected watchItem(item: N): (() => void) | undefined {
    return (item as SelectionItem).watch?.('update', () => this.invalidate())
  }
  protected membersChanged(): void {}

  select(target: N | readonly N[], additive = false): void {
    const next = new Set(additive ? this.members : [])
    for (const item of Array.isArray(target) ? target : [target]) {
      if (item && this.accepts(item)) for (const member of this.expand(item)) next.add(member)
    }
    this.replace(next)
  }

  deselect(target?: N | readonly N[]): void {
    if (!target) return this.clear()
    const next = new Set(this.members)
    for (const item of Array.isArray(target) ? target : [target]) {
      if (item) for (const member of this.expand(item)) next.delete(member)
    }
    this.replace(next)
  }

  clear(): void { if (this.members.length) this.replace(new Set()) }

  cleanOrphanedItems(root: { contains(item: N): boolean }): void {
    const kept = this.members.filter(item => root.contains(item))
    if (kept.length !== this.members.length) this.replace(new Set(kept))
  }

  private replace(next: Set<N>): void {
    if (next.size === this.members.length && this.members.every(item => next.has(item))) return
    for (const [item, release] of this.subscriptions) {
      if (next.has(item)) continue
      release?.()
      this.subscriptions.delete(item)
    }
    this.members = Object.freeze([...next])
    for (const item of next) {
      if (!this.subscriptions.has(item)) this.subscriptions.set(item, this.watchItem(item))
    }
    this.invalidateBounds()
    this.membersChanged()
    this.fire('change')
  }

  protected invalidateBounds(): void { this.bounds = null; this.boxes.length = 0 }

  invalidate(): void {
    this.invalidateBounds()
    this.fire('update')
  }

  get world_bbox(): Rectangle | null {
    // A renderer may already have refreshed an item's bounds after its parent moved.
    if (this.bounds && this.members.every((item, index) =>
      (item as SelectionItem).hasCachedBounds && this.boundsOf(item) === this.boxes[index])) return this.bounds
    this.boxes.length = 0
    let bounds: Rectangle | null = null
    for (const item of this.members) {
      const box = this.boundsOf(item)
      this.boxes.push(box)
      if (box) bounds = bounds ? bounds.expand(box) : box.copy()
    }
    return this.bounds = bounds
  }
}

export { MarqueeInteraction, type MarqueeInput, type MarqueeOptions, type SelectionMode } from './marquee.js'
export { SelectionPress, type SelectionPressOptions } from './selection_press.js'
