/** A one-shot, asynchronous frame source, such as a browser window. */
export interface FrameSource {
  requestAnimationFrame(callback: () => void): number
  cancelAnimationFrame(id: number): void
}

/** Coalesce requests for one view. The callback reads the latest state. */
export class FrameScheduler {
  private id: number | null = null
  private destroyed = false

  constructor(private readonly draw: () => void, private readonly source: FrameSource = globalThis) {}

  request(): void {
    if (!this.destroyed && this.id === null) {
      this.id = this.source.requestAnimationFrame(this.run)
    }
  }

  private readonly run = () => {
    // Changes during drawing may already require another frame.
    this.id = null
    if (!this.destroyed) this.draw()
  }

  cancel(): void {
    if (this.id === null) return
    this.source.cancelAnimationFrame(this.id)
    this.id = null
  }

  /** Draw immediately, replacing any queued frame. */
  renderNow(): void {
    this.cancel()
    if (!this.destroyed) this.draw()
  }

  /** Permanently stop this scheduler. */
  destroy(): void {
    this.destroyed = true
    this.cancel()
  }
}
