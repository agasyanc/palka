/** A synchronous edit. Input can be a point, a value or an application event. */
export interface Interaction<T> {
  begin?(): void
  update(input: T): void
  commit(): void
  cancel(): void
}

export class InteractionController<T> {
  // A new run has its own identity even when a callback restarts the same instance.
  private run: { interaction: Interaction<T> } | null = null

  get current(): Interaction<T> | null { return this.run?.interaction ?? null }
  get active(): boolean { return this.run !== null }

  begin(interaction: Interaction<T>): void {
    if (this.active) throw new Error('Interaction already active')
    this.run = { interaction }
    this.invoke(edit => edit.begin?.())
  }

  update(input: T): void {
    this.invoke(edit => edit.update(input))
  }

  private invoke(action: (edit: Interaction<T>) => void): void {
    const run = this.run
    if (!run) return
    try {
      action(run.interaction)
    } catch (error) {
      if (this.run === run) this.cancel()
      throw error
    }
  }

  commit(): void { this.finish('commit') }
  cancel(): void { this.finish('cancel') }

  private finish(action: 'commit' | 'cancel'): void {
    const interaction = this.current
    this.run = null
    interaction?.[action]()
  }
}

/** Pass distance from the press in the same units as the threshold. */
export class DragThreshold {
  private crossed = false

  constructor(readonly distance: number) {
    if (!Number.isFinite(distance) || distance < 0) throw new RangeError('Expected a finite non-negative drag threshold')
  }

  get active(): boolean { return this.crossed }

  update(distance: number): boolean {
    if (distance > this.distance) this.crossed = true
    return this.crossed
  }

  reset(): void { this.crossed = false }
}
