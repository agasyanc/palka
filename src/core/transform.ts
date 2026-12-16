import type { Point } from 'palka/geometry'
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

  protected get hasApplied(): boolean { return this.run?.applied ?? false }

  protected abstract calculate(input: Input): Value | undefined
  protected abstract apply(value: Value, input: Input): void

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
    this.apply(value, input)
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

/** A pointer in the same coordinate system as the start of the translation. */
export interface TranslateInput {
  pointer: Point
  shift?: boolean
  alt?: boolean
  primary?: boolean
}

export interface TranslateOptions<Input extends TranslateInput = TranslateInput> extends TransformSession {
  start: Point
  /** Start strictly beyond this distance. Defaults to 3. */
  threshold?: number
  /** Convert total displacement to logical screen pixels. Defaults to its length. */
  screenDistance?(delta: Point, input: Input): number
  constrain?(delta: Point, input: Input): Point
  snap?(delta: Point, input: Input): Point
  /** Preview the total displacement from the initial state, including a return to zero. */
  apply(delta: Point, input: Input): void
}

/** One pointer translation. The host owns the targets, coordinate space and history. */
export class TranslateInteraction<Input extends TranslateInput = TranslateInput>
  extends TransformInteraction<Input, Point> {
  private readonly origin: Point
  private readonly threshold: number

  constructor(private readonly translation: TranslateOptions<Input>) {
    super(translation)
    this.origin = translation.start.copy()
    this.threshold = translation.threshold ?? 3
    if (!Number.isFinite(this.threshold) || this.threshold < 0) throw new RangeError('Invalid drag threshold')
  }

  get dragging(): boolean { return this.hasApplied }

  protected calculate(input: Input): Point | undefined {
    const delta = input.pointer.subtract(this.origin)
    if (this.dragging) return delta
    const distance = this.translation.screenDistance?.(delta, input) ?? delta.length()
    if (distance > this.threshold) return delta
  }

  protected apply(delta: Point, input: Input): void {
    const edit = this.translation
    if (edit.constrain) delta = edit.constrain(delta, input)
    if (!this.dragging) return
    if (edit.snap) delta = edit.snap(delta, input)
    if (this.dragging) edit.apply(delta, input)
  }
}
