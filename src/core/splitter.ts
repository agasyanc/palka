import { pointerDrag } from './pointer_drag.js'

export interface SplitterOptions {
  element?: HTMLElement
  label: string
  orientation: 'vertical' | 'horizontal'
  value: () => number
  min: number
  max: () => number
  /** Signed units per CSS pixel, sampled once per gesture. */
  scale?: () => number
  step?: number
  format?: (value: number) => string
  onPreview(value: number): void
  onCommit(value: number): void
}

/** Controlled separator. render() projects the latest host value outside a drag. */
export class Splitter {
  readonly element: HTMLElement
  private readonly lifetime = new AbortController()
  private release?: () => void

  constructor(private readonly options: SplitterOptions) {
    const { element = document.createElement('div'), label, orientation, min, scale = () => 1 } = options
    this.element = element
    element.classList.add('palka-splitter')
    element.tabIndex = 0
    element.setAttribute('role', 'separator')
    element.setAttribute('aria-label', label)
    element.setAttribute('aria-orientation', orientation)
    element.setAttribute('aria-valuemin', String(min))
    const vertical = orientation === 'vertical'
    const events = { signal: this.lifetime.signal }
    element.addEventListener('keydown', e => {
      if (this.release) return
      const step = (options.step ?? 1) * (e.shiftKey ? 5 : 1)
      const delta = e.key === (vertical ? 'ArrowLeft' : 'ArrowUp') ? -step :
        e.key === (vertical ? 'ArrowRight' : 'ArrowDown') ? step : 0
      if (!delta && e.key !== 'Home' && e.key !== 'End') return
      e.preventDefault()
      e.stopPropagation()
      const start = this.current()
      this.finish(start, e.key === 'Home' ? min : e.key === 'End' ? options.max() : start + delta * Math.sign(scale()))
    }, events)
    element.addEventListener('pointerdown', e => {
      if (e.button !== 0 || this.release) return
      const factor = scale()
      if (!Number.isFinite(factor)) return
      e.preventDefault()
      element.focus({ preventScroll: true })
      const start = this.current()
      const at = (p: PointerEvent) => start + (vertical ? p.clientX - e.clientX : p.clientY - e.clientY) * factor
      this.release = pointerDrag(element, e, {
        move: p => this.project(this.clamp(at(p))),
        commit: p => this.finish(start, at(p)),
        cancel: () => this.cancel()
      })
    }, events)
    this.render()
  }

  private clamp(value: number) {
    return Math.max(this.options.min, Math.min(this.options.max(), Math.round(value)))
  }
  private current() { return this.clamp(this.options.value()) }
  private project(value: number) {
    this.element.setAttribute('aria-valuemax', String(this.options.max()))
    this.element.setAttribute('aria-valuenow', String(value))
    this.element.setAttribute('aria-valuetext', this.options.format?.(value) ?? String(value))
    this.options.onPreview(value)
  }
  private finish(start: number, next: number) {
    this.release = undefined
    const value = this.clamp(next)
    if (value !== start) this.options.onCommit(value)
    this.render()
  }
  render() {
    if (!this.release && !this.element.hidden && !this.lifetime.signal.aborted) this.project(this.current())
  }
  cancel() {
    this.release?.()
    this.release = undefined
    this.render()
  }
  destroy() {
    if (this.release) this.cancel()
    this.lifetime.abort()
  }
}
