import type { Interaction } from './interaction.js'

/** Editor-owned resources for one run. Cancellation must tolerate partial setup. */
export interface TransformSession {
  begin?(): void
  beforeFirstApply?(): void
  updated?(): void
  commit(): void
  cancel(): void
  dispose?(): void
}

/** Use with InteractionController, which cancels on begin or update errors. */
export abstract class TransformInteraction<Input, Value> implements Interaction<Input> {
  private run?: { applied: boolean }

  constructor(private readonly session: TransformSession) {}

  protected abstract calculate(input: Input): Value | undefined
  protected abstract apply(value: Value): void

  begin(): void {
    this.run = { applied: false }
    this.session.begin?.()
  }

  update(input: Input): void {
    const run = this.run
    if (!run) return
    const value = this.calculate(input)
    if (value === undefined || this.run !== run) return
    if (!run.applied) {
      run.applied = true
      this.session.beforeFirstApply?.()
      if (this.run !== run) return
    }
    this.apply(value)
    if (this.run === run) this.session.updated?.()
  }

  commit(): void { this.finish('commit') }
  cancel(): void { this.finish('cancel') }

  private finish(action: 'commit' | 'cancel'): void {
    if (!this.run) return
    this.run = undefined
    try { this.session[action]() }
    finally { this.session.dispose?.() }
  }
}
