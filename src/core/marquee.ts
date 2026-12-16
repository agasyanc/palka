import type { Interaction } from './interaction.js'
import { Rectangle, type Point } from 'palka/geometry'

export type SelectionMode = 'replace' | 'add' | 'subtract' | 'toggle'

export interface MarqueeInput {
  pointer: Point
  shift?: boolean
  alt?: boolean
}

export interface MarqueeOptions<T, Input extends MarqueeInput = MarqueeInput> {
  start: Point
  selection: {
    readonly items: readonly T[]
    select(items: readonly T[]): void
  }
  hitTest(rect: Rectangle, input: Input): readonly T[]
  mode?(input: Input): SelectionMode
  /** Start strictly beyond this distance. Defaults to zero. */
  threshold?: number
  screenDistance?(delta: Point, input: Input): number
}

/** A drag selects against the membership at press time, even when the box shrinks. */
export class MarqueeInteraction<T, Input extends MarqueeInput = MarqueeInput> implements Interaction<Input> {
  private readonly origin: Point
  private readonly threshold: number
  private initial?: readonly T[]
  private box: Rectangle | null = null

  constructor(private readonly options: MarqueeOptions<T, Input>) {
    this.origin = options.start.copy()
    this.threshold = options.threshold ?? 0
    if (!Number.isFinite(this.threshold) || this.threshold < 0) throw new RangeError('Invalid drag threshold')
  }

  get rect(): Rectangle | null { return this.box }
  get dragging(): boolean { return this.box !== null }

  begin(): void {
    this.initial = this.options.selection.items.slice()
    this.box = null
  }

  update(input: Input): void {
    const initial = this.initial
    if (!initial) return
    const delta = input.pointer.subtract(this.origin)
    if (!this.box && (this.options.screenDistance?.(delta, input) ?? delta.length()) <= this.threshold) return
    if (initial !== this.initial) return
    const rect = new Rectangle(this.origin.x, this.origin.y, delta.x, delta.y)
    this.box = rect
    const mode = this.options.mode?.(input) ?? (input.shift ? 'add' : 'replace')
    const hits = this.options.hitTest(rect, input)
    if (initial !== this.initial) return
    const selection = this.options.selection
    if (mode === 'replace') return selection.select(hits)
    const next = new Set(initial)
    if (mode === 'add') {
      for (const item of hits) next.add(item)
    } else if (mode === 'subtract') {
      for (const item of hits) next.delete(item)
    } else if (mode === 'toggle') {
      for (const item of new Set(hits)) if (!next.delete(item)) next.add(item)
    } else throw new RangeError('Unknown selection mode')
    selection.select([...next])
  }

  commit(): void {
    this.initial = undefined
    this.box = null
  }

  cancel(): void {
    const initial = this.initial
    this.commit()
    if (initial) this.options.selection.select(initial)
  }
}
