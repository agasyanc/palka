import { InteractionController, type Interaction } from './interaction.js'
import { SelectionPress, type SelectionPressOptions } from './selection_press.js'

export type MoveAction<I> = Interaction<I> & { readonly dragging?: boolean }

export interface MovePlan<I, T> {
  selection?: SelectionPressOptions<T>
  /** Called after selection changes. Return an interaction that has not started yet. */
  create?(start: I): MoveAction<I> | null
}

type Gesture<I> = {
  last: I
  press?: Pick<SelectionPress<unknown>, 'begin' | 'finish' | 'cancel'>
}

/** One pointer gesture. The host chooses the hit, input coordinates and edit. */
export class MoveTool<I> {
  readonly name = 'move'
  private readonly controller = new InteractionController<I>()
  private gesture: Gesture<I> | null = null

  get active(): boolean { return !!this.gesture }
  get current(): MoveAction<I> | null { return this.controller.current }
  get lastInput(): I | null { return this.gesture ? this.gesture.last : null }

  pointerdown<T>(input: I, plan: MovePlan<I, T>): void {
    if (this.active) throw new Error('Move gesture already active')
    const gesture = this.gesture = {
      last: input, press: plan.selection && new SelectionPress(plan.selection)
    }
    try {
      gesture.press?.begin()
      if (this.gesture !== gesture) return
      const action = plan.create?.(input)
      if (action && this.gesture === gesture) this.controller.begin(action)
    } catch (error) {
      if (this.gesture === gesture) this.cancel()
      throw error
    }
  }

  pointerdrag(input: I): void {
    const gesture = this.gesture
    if (!gesture) return
    gesture.last = input
    try { this.controller.update(input) }
    catch (error) {
      if (this.gesture === gesture) this.cancel()
      throw error
    }
  }

  /** Only supply a final sample if it still needs applying. */
  pointerup(finalInput?: I, fallbackDragged = false): { dragged: boolean } | null {
    const gesture = this.gesture
    if (!gesture) return null
    if (finalInput !== undefined) this.pointerdrag(finalInput)
    if (this.gesture !== gesture) return null
    const dragged = this.current?.dragging ?? fallbackDragged
    this.gesture = null
    try { this.controller.commit() }
    catch (error) {
      gesture.press?.cancel()
      throw error
    }
    gesture.press?.finish({ dragged })
    return { dragged }
  }

  cancel(): boolean {
    const gesture = this.gesture
    if (!gesture) return false
    this.gesture = null
    try { this.controller.cancel() }
    finally { gesture.press?.cancel() }
    return true
  }

  deactivate(): void { this.cancel() }
}
