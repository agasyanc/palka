import Rectangle from './rectangle.js'

type Entry<T> = { bounds: Rectangle } & (
  { item: T } | { left: Entry<T>; right: Entry<T> }
)

/** Snapshot of ordered bounds, for repeated queries on stable geometry. */
export class SpatialIndex<T> {
  private readonly root?: Entry<T>

  constructor(items: readonly T[], boundsOf: (item: T) => Rectangle) {
    // Never reorder siblings: callers rely on paint order and first-hit ties.
    function build(start: number, end: number): Entry<T> {
      if (end - start === 1) {
        const item = items[start]
        return { item, bounds: boundsOf(item).copy() }
      }
      const mid = start + Math.floor((end - start) / 2)
      const left = build(start, mid)
      const right = build(mid, end)
      return { bounds: left.bounds.expand(right.bounds), left, right }
    }
    if (items.length) this.root = build(0, items.length)
  }

  /** Include touching edges, points and axis-aligned lines. */
  query(area: Rectangle): T[] {
    const matches: T[] = []
    this.visit(box => box.left <= area.right && box.right >= area.left &&
      box.top <= area.bottom && box.bottom >= area.top, item => matches.push(item))
    return matches
  }

  /** Returning false for a box skips every item inside it. */
  visit(intersects: (bounds: Readonly<Rectangle>) => boolean, accept: (item: T) => void): void {
    function walk(entry: Entry<T>): void {
      if (!intersects(entry.bounds)) return
      if ('item' in entry) accept(entry.item)
      else {
        walk(entry.left)
        walk(entry.right)
      }
    }
    if (this.root) walk(this.root)
  }
}
