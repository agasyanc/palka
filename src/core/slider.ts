import { Control } from './control.js'

export type SliderOptions = (
  | { label: string, element?: undefined, showValue?: boolean }
  | { element: HTMLInputElement, label?: string, showValue?: never }
) & {
  min?: number
  max?: number
  step?: number
  value?: number
  disabled?: boolean
  format?: (value: number) => string
  onBegin?: (initial: number) => void
  onPreview?: (value: number) => void
  onCommit?: (value: number) => void
  onCancel?: (initial: number) => void
}

const keys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown'])

/** A single native range. The browser handles stepping, direction and pointer geometry. */
export class Slider extends Control<HTMLInputElement> {
  readonly root: HTMLElement
  readonly readout?: HTMLSpanElement
  private initial: number
  private active = false
  private key?: string
  private pointer?: AbortController
  private cancelled = false

  constructor(private readonly options: SliderOptions) {
    const input = options.element ?? document.createElement('input')
    if (options.element && input.type !== 'range') throw new TypeError('Expected a range input')
    if ((!options.element || options.label !== undefined) && !options.label?.trim()) throw new TypeError('Expected a non-empty slider label')
    super(input, options.disabled)
    if (options.element) {
      this.root = input
      if (options.label) input.setAttribute('aria-label', options.label)
    } else {
      input.type = 'range'
      this.root = document.createElement('label')
      this.root.className = 'palka-slider'
      this.root.append(options.label, input)
      if (options.showValue) {
        this.readout = document.createElement('span')
        this.readout.setAttribute('aria-hidden', 'true')
        this.root.append(this.readout)
      }
    }
    input.classList.add('palka-range')
    for (const attr of ['min', 'max', 'step'] as const) {
      if (options[attr] !== undefined) input[attr] = String(options[attr])
    }
    if (options.value !== undefined) input.valueAsNumber = options.value
    this.initial = this.value
    this.display()
    const events = { signal: this.lifetime.signal }
    input.addEventListener('input', () => this.preview(), events)
    input.addEventListener('change', () => {
      if (this.key || this.pointer) return
      // Assistive technology may dispatch change without a preceding input.
      if (!this.active && this.value !== this.initial) this.preview()
      this.commit()
    }, events)
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.active) {
        event.preventDefault()
        event.stopPropagation()
        this.cancel()
      } else if (keys.has(event.key)) {
        if (this.pointer || this.cancelled) event.preventDefault()
        else this.key = event.key
      }
    }, events)
    input.addEventListener('keyup', event => {
      if (event.key === this.key) this.finish()
    }, events)
    input.addEventListener('pointerdown', event => {
      if (this.disabled || event.button !== 0 || this.pointer) return
      if (this.key) this.finish()
      this.pointer = new AbortController()
      // The pointer can be released outside the track, including after Escape.
      input.ownerDocument.addEventListener('pointerup', up => {
        if (up.pointerId === event.pointerId) this.finish()
      }, { capture: true, signal: this.pointer.signal })
    }, events)
    input.addEventListener('pointercancel', () => {
      this.cancel()
      this.finish()
    }, events)
    input.addEventListener('blur', () => this.finish(), events)
  }

  override get disabled() { return super.disabled }
  override set disabled(value: boolean) {
    if (value) {
      this.cancel()
      this.finish()
    }
    super.disabled = value
  }

  get editing() { return this.active }
  get value() { return this.element.valueAsNumber }
  set value(value: number) { this.sync(value) }

  sync(value: number) {
    if (this.active) return false
    this.element.valueAsNumber = value
    this.initial = this.value
    this.display()
    return true
  }

  private display() {
    const text = this.options.format?.(this.value)
    if (text !== undefined) this.element.setAttribute('aria-valuetext', text)
    if (this.readout) this.readout.textContent = text ?? this.element.value
  }

  private preview() {
    if (this.cancelled || this.disabled) {
      this.element.valueAsNumber = this.initial
      return
    }
    if (!this.active) {
      if (this.value === this.initial) return
      this.active = true
      this.options.onBegin?.(this.initial)
    }
    this.display()
    this.options.onPreview?.(this.value)
  }

  private finish() {
    this.pointer?.abort()
    this.pointer = undefined
    this.key = undefined
    this.cancelled = false
    this.commit()
  }

  commit() {
    if (!this.active) return
    this.active = false
    this.initial = this.value
    this.options.onCommit?.(this.value)
  }

  cancel() {
    if (!this.active) return
    this.cancelled = !!this.pointer || !!this.key
    this.active = false
    this.sync(this.initial)
    this.options.onCancel?.(this.initial)
  }

  override destroy() {
    super.destroy()
    this.pointer?.abort()
    this.cancel()
  }
}
