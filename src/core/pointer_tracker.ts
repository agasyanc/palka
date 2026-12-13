import { DragThreshold } from './interaction.js'
import type { InputEvent } from './input.js'

export type PointerSample = Pick<InputEvent, 'pointerId' | 'screenX' | 'screenY'>
export type PointerMove = 'ignored' | 'pending' | 'start' | 'drag'

/** One gesture per tracker. Keep samples stable while the gesture is active. */
export class PointerTracker<T extends PointerSample = PointerSample> {
  private first: T | null = null
  private latest: T | null = null
  private readonly threshold: DragThreshold

  constructor({ dragThreshold = 0 } = {}) {
    this.threshold = new DragThreshold(dragThreshold)
  }

  get active(): boolean { return this.first !== null }
  get dragging(): boolean { return this.threshold.active }
  get pointerId(): number | null { return this.first ? this.first.pointerId ?? 0 : null }
  get start(): T | null { return this.first }
  get current(): T | null { return this.latest }

  owns(pointerId: number): boolean { return this.pointerId === pointerId }

  down(sample: T): boolean {
    if (this.active) return false
    this.first = this.latest = sample
    return true
  }

  move(sample: T): PointerMove {
    if (!this.first || !this.owns(sample.pointerId ?? 0)) return 'ignored'
    this.latest = sample
    if (this.dragging) return 'drag'
    const distance = Math.hypot(sample.screenX - this.first.screenX, sample.screenY - this.first.screenY)
    return this.threshold.update(distance) ? 'start' : 'pending'
  }

  up(pointerId: number): boolean {
    return this.owns(pointerId) && this.cancel()
  }

  cancel(pointerId?: number): boolean {
    if (!this.active || (pointerId !== undefined && !this.owns(pointerId))) return false
    this.first = this.latest = null
    this.threshold.reset()
    return true
  }
}
