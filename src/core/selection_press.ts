import type { SelectionMode } from './marquee.js'

export interface SelectionPressOptions<T> {
  selection: {
    readonly items: readonly T[]
    isSelected(item: T): boolean
    select(target: T | readonly T[], additive?: boolean): void
    deselect(item: T): void
  }
  target: T
  mode?: SelectionMode
  /** In replace mode, keep the group for dragging and narrow it only on click. */
  preserveGroup?: boolean
}

/** Resolves membership on press and release. The host interaction owns the drag threshold. */
export class SelectionPress<T> {
  private active = false
  private pending?: 'remove' | 'replace'
  private before?: readonly T[]

  constructor(private readonly options: SelectionPressOptions<T>) {}

  begin(): void {
    if (this.active) throw new Error('Selection press already active')
    const { selection, target, mode = 'replace', preserveGroup } = this.options
    const included = selection.isSelected(target)
    this.active = true
    if (included) {
      if (mode === 'toggle' || mode === 'subtract') {
        this.pending = 'remove'
        return
      }
      if (mode === 'add') return
      if (preserveGroup) {
        this.pending = 'replace'
        return
      }
      if (selection.items.length === 1 && selection.items[0] === target) return
    } else if (mode === 'subtract') return

    this.before = selection.items.slice()
    try { selection.select(target, mode !== 'replace') }
    catch (error) {
      this.cancel()
      throw error
    }
  }

  finish({ dragged }: { dragged: boolean }): void {
    const pending = this.pending
    this.reset()
    if (dragged || !pending) return
    const { selection, target } = this.options
    if (pending === 'remove') selection.deselect(target)
    else selection.select(target)
  }

  cancel(): void {
    const before = this.before
    this.reset()
    if (before) this.options.selection.select(before)
  }

  private reset(): void {
    this.active = false
    this.pending = undefined
    this.before = undefined
  }
}
