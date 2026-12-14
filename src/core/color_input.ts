import { Control } from './control.js'
import { Color, applyColorChange, parseColorChange, type ColorChange } from 'palka/color'

export interface MixedChannels { rgb?: boolean, alpha?: boolean }

export interface ColorInputOptions {
  label: string
  hideLabel?: boolean
  value: Color
  mixed?: MixedChannels
  hex?: boolean
  alpha?: boolean
  disabled?: boolean
  onBegin?: (initial: Color) => void
  onPreview?: (change: ColorChange) => void
  onCommit?: (change: ColorChange) => void
  onCancel?: (initial: Color) => void
}

let serial = 0

/** A native RGB picker with optional text and opacity fields. */
export class ColorInput extends Control<HTMLInputElement> {
  readonly root = document.createElement('div')
  readonly caption?: HTMLSpanElement
  readonly hex?: HTMLInputElement
  readonly opacity?: HTMLInputElement
  readonly message = document.createElement('span')
  private initial: Color
  private mixed: MixedChannels
  private draft?: HTMLInputElement
  private valid = false
  private last?: string
  private change?: ColorChange

  constructor(private readonly options: ColorInputOptions) {
    super(document.createElement('input'))
    const { label, hideLabel, value } = options
    if (!label.trim()) throw new TypeError('Expected a non-empty color label')
    this.initial = value
    this.mixed = options.mixed ?? {}
    this.root.className = 'palka-color'
    this.root.setAttribute('role', 'group')
    this.root.setAttribute('aria-label', label)
    if (!hideLabel) {
      const caption = this.caption = document.createElement('span')
      caption.textContent = label
      this.root.append(caption)
    }
    this.element.type = 'color'
    this.element.setAttribute('aria-label', label)
    this.root.append(this.element)
    if (options.hex !== false) {
      this.hex = document.createElement('input')
      this.hex.spellcheck = false
      this.hex.autocomplete = 'off'
      this.hex.setAttribute('aria-label', label + ' hex value')
      this.root.append(this.hex)
    }
    if (options.alpha) {
      this.opacity = document.createElement('input')
      this.opacity.inputMode = 'decimal'
      this.opacity.setAttribute('aria-label', label + ' opacity, %')
      const box = document.createElement('span')
      box.className = 'palka-opacity'
      const unit = document.createElement('span')
      unit.textContent = '%'
      unit.setAttribute('aria-hidden', 'true')
      box.append(this.opacity, unit)
      this.root.append(box)
    }
    this.message.id = 'palka-color-error-' + ++serial
    this.message.setAttribute('role', 'alert')
    this.message.className = 'palka-error'
    this.root.append(this.message)
    const events = { signal: this.lifetime.signal }
    for (const field of [this.element, this.hex, this.opacity]) {
      if (!field) continue
      field.addEventListener('input', () => this.preview(field), events)
      field.addEventListener('change', () => {
        // Text input already delivered its draft. Enter or Escape can trigger
        // a trailing native change when the field loses focus.
        if (field === this.element) this.preview(field)
        if (this.draft === field) this.commit()
      }, events)
      field.addEventListener('blur', () => {
        if (this.draft === field && !this.commit()) this.cancel()
      }, events)
      field.addEventListener('keydown', event => {
        if (event.key === 'Escape' && this.draft) {
          event.preventDefault()
          event.stopPropagation()
          this.cancel()
        } else if (event.key === 'Enter' && field !== this.element) {
          event.preventDefault()
          event.stopPropagation()
          this.preview(field)
          if (this.commit()) field.blur()
        }
      }, events)
    }
    this.disabled = !!options.disabled
    this.render(value, this.mixed)
  }

  get editing() { return !!this.draft }
  get value() { return this.change ? applyColorChange(this.initial, this.change) : this.initial }
  override get disabled() { return super.disabled }
  override set disabled(value: boolean) {
    if (value) this.cancel()
    super.disabled = value
    if (this.hex) this.hex.disabled = value
    if (this.opacity) this.opacity.disabled = value
  }

  sync(value: Color, mixed: MixedChannels = {}) {
    if (this.editing) return false
    this.initial = value
    this.mixed = mixed
    this.render(value, mixed)
    return true
  }

  private render(value: Color, mixed: MixedChannels) {
    if (this.draft !== this.element) this.element.value = value.toHexString()
    if (this.hex && this.draft !== this.hex) {
      this.hex.placeholder = mixed.rgb ? 'Mixed' : '#rrggbb'
      this.hex.value = mixed.rgb ? '' : value.toHexString()
    }
    if (this.opacity && this.draft !== this.opacity) {
      this.opacity.placeholder = mixed.alpha ? 'Mixed' : '100'
      this.opacity.value = mixed.alpha ? '' : String(Math.round(value.alpha * 10000) / 100)
    }
    this.element.setAttribute('aria-description', mixed.rgb ? 'Mixed colors' : value.toHexString())
  }

  private parse(field: HTMLInputElement): ColorChange | null {
    if (field !== this.opacity) return parseColorChange(field.value)
    const text = field.value.trim().replace(',', '.')
    const percent = Number(text)
    return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) && percent <= 100
      ? { type: 'alpha', alpha: percent / 100 } : null
  }

  private preview(field: HTMLInputElement) {
    if (this.disabled || (this.draft === field && this.last === field.value)) return
    if (!this.draft && field === this.element && !this.mixed.rgb && field.value === this.initial.toHexString()) return
    if (!this.draft && field === this.opacity && !this.mixed.alpha &&
        field.value === String(Math.round(this.initial.alpha * 10000) / 100)) return
    this.draft = field
    this.last = field.value
    this.clearError(field)
    const change = this.parse(field)
    this.valid = !!change
    if (!change) return
    const begin = !this.change
    this.change = change
    if (begin) this.options.onBegin?.(this.initial)
    this.render(this.value, this.remaining(change))
    this.options.onPreview?.(change)
  }

  private remaining(change: ColorChange): MixedChannels {
    return { rgb: change.type === 'alpha' && this.mixed.rgb, alpha: change.type === 'rgb' && this.mixed.alpha }
  }

  private clearError(field: HTMLInputElement) {
    field.removeAttribute('aria-invalid')
    field.removeAttribute('aria-describedby')
    if (this.message.textContent) this.message.textContent = ''
  }

  private reset() {
    if (this.draft) this.clearError(this.draft)
    this.draft = undefined
    this.last = undefined
    this.change = undefined
  }

  commit() {
    const field = this.draft
    if (!field) return true
    const change = this.change
    if (!change || !this.valid) {
      field.setAttribute('aria-invalid', 'true')
      field.setAttribute('aria-describedby', this.message.id)
      this.message.textContent = field === this.opacity ? 'Enter a percentage from 0 to 100.' : 'Enter a hex or RGB color.'
      return false
    }
    const value = this.value
    const mixed = this.remaining(change)
    if (value.r === this.initial.r && value.g === this.initial.g && value.b === this.initial.b &&
        value.alpha === this.initial.alpha && !!mixed.rgb === !!this.mixed.rgb && !!mixed.alpha === !!this.mixed.alpha) {
      this.cancel()
      return true
    }
    this.reset()
    this.sync(value, mixed)
    this.options.onCommit?.(change)
    return true
  }

  cancel() {
    const notify = !!this.change
    this.reset()
    this.render(this.initial, this.mixed)
    if (notify) this.options.onCancel?.(this.initial)
  }

  override destroy() {
    super.destroy()
    this.cancel()
  }
}
