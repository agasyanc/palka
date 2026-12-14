import { Control } from './control.js'
import { NumberEdit, type NumberChange, type NumberValue } from 'palka/number'

export interface FieldOptions {
  label: string
  hideLabel?: boolean
  prefix?: string
  unit?: string
  description?: string
}

let serial = 0
function identify(node: HTMLElement) {
  if (!node.id) {
    let id: string
    do { id = 'palka-field-' + ++serial } while (node.ownerDocument.getElementById(id))
    node.id = id
  }
  return node.id
}

/** Wrap a native labelable control. The caller owns its behavior and lifetime. */
export class Field {
  readonly root: HTMLDivElement
  readonly box: HTMLDivElement
  readonly label?: HTMLLabelElement
  readonly prefix?: HTMLDivElement
  private message?: HTMLElement

  constructor(readonly element: HTMLElement, options: FieldOptions) {
    if (!options.label.trim()) throw new TypeError('Expected a non-empty field label')
    const doc = element.ownerDocument
    this.root = doc.createElement('div')
    this.root.className = 'palka-field'
    if (options.hideLabel) element.setAttribute('aria-label', options.label)
    else {
      this.label = doc.createElement('label')
      this.label.htmlFor = identify(element)
      this.label.textContent = options.label
      this.root.append(this.label)
    }
    this.box = doc.createElement('div')
    this.box.className = 'palka-input'
    this.root.append(this.box)
    if (options.prefix) {
      this.prefix = doc.createElement('div')
      this.prefix.className = 'palka-prefix'
      this.prefix.setAttribute('aria-hidden', 'true')
      this.prefix.textContent = options.prefix
      this.box.append(this.prefix)
    }
    this.box.append(element)
    if (options.unit) this.describe(this.box, options.unit, 'palka-unit')
    if (options.description) this.describe(this.root, options.description, 'palka-description')
  }

  private describe(parent: HTMLElement, text: string, name: string) {
    const node = parent.ownerDocument.createElement('span')
    node.className = name
    node.textContent = text
    parent.append(node)
    const previous = this.element.getAttribute('aria-describedby')
    this.element.setAttribute('aria-describedby', [previous, identify(node)].filter(Boolean).join(' '))
    return node
  }

  set error(text: string | null) {
    if (text) {
      if (!this.message) {
        this.message = this.describe(this.root, '', 'palka-error')
        this.message.setAttribute('role', 'alert')
      }
      this.message.textContent = text
      this.element.setAttribute('aria-invalid', 'true')
    } else if (this.message) {
      this.message.textContent = ''
      this.element.removeAttribute('aria-invalid')
    }
  }
}

type InputSource = (FieldOptions & { element?: undefined }) | {
  /** Attach in place. The host supplies the surrounding markup and accessible name. */
  element: HTMLInputElement
  label?: string
}

type InputBase = InputSource & {
  disabled?: boolean
  readOnly?: boolean
  placeholder?: string
  onBegin?: (initial: string) => void
  onCancel?: () => void
}

export type InputOptions = InputBase & {
  value?: string
  onPreview?: (text: string) => void
  onCommit?: (text: string) => void
}

export class Input extends Control<HTMLInputElement> {
  readonly field?: Field
  readonly root: HTMLElement
  private initial: string
  private active = false
  private composing = false
  private lastPreview?: string

  constructor(private readonly options: InputOptions) {
    const input = options.element ?? document.createElement('input')
    super(input, options.disabled)
    if (!options.element) this.field = new Field(input, options)
    else if (options.label) input.setAttribute('aria-label', options.label)
    this.root = this.field?.root ?? input
    input.classList.add('palka-input-control')
    if (options.value !== undefined) input.value = options.value
    if (options.readOnly !== undefined) input.readOnly = options.readOnly
    if (options.placeholder !== undefined) input.placeholder = options.placeholder
    this.initial = input.value
    const events = { signal: this.lifetime.signal }
    this.field?.box.addEventListener('click', () => input.focus(), events)
    input.addEventListener('focus', () => { if (!this.active) this.initial = input.value }, events)
    input.addEventListener('compositionstart', () => { this.composing = true }, events)
    input.addEventListener('compositionend', () => {
      if (!this.composing) return
      this.composing = false
      this.preview(input.value)
    }, events)
    input.addEventListener('input', event => {
      if (!this.composing && !(event as InputEvent).isComposing) this.preview(input.value)
    }, events)
    input.addEventListener('blur', () => {
      if (this.composing) {
        this.composing = false
        this.preview(input.value)
      }
      this.commit()
    }, events)
    input.addEventListener('keydown', event => {
      if (event.isComposing || this.composing || event.defaultPrevented) return
      if (event.key !== 'Escape' && event.key !== 'Enter') return
      event.preventDefault()
      if (event.key === 'Escape') this.cancel()
      input.blur()
      this.commit()
    }, events)
  }

  get editing() { return this.active || this.composing }
  get isComposing() { return this.composing }
  get value() { return this.element.value }
  set value(text: string) {
    if (this.element.value !== text) {
      this.element.value = text
      this.lastPreview = undefined
    }
    if (!this.active) this.initial = this.element.value
  }

  sync(text: string) {
    if (this.editing) return false
    this.value = text
    return true
  }

  begin() {
    if (this.active || this.disabled || this.element.readOnly || this.lifetime.signal.aborted) return
    this.active = true
    this.options.onBegin?.(this.initial)
  }

  preview(text: string) {
    this.begin()
    if (!this.active || this.lastPreview === text) return
    this.value = text
    this.lastPreview = text
    this.options.onPreview?.(text)
  }

  commit() {
    if (!this.active) return
    this.active = false
    this.lastPreview = undefined
    this.options.onCommit?.(this.value)
    this.initial = this.value
  }

  cancel() {
    if (!this.active && !this.composing) return
    this.composing = false
    const notify = this.active
    this.active = false
    this.lastPreview = undefined
    this.value = this.initial
    if (notify) this.options.onCancel?.()
  }

  override destroy() {
    super.destroy()
    this.cancel()
  }
}

export type NumberInputOptions = InputBase & {
  value?: NumberValue
  relativeMinusWhenMixed?: boolean
  mixedLabel?: string
  step?: number
  largeStep?: number
  smallStep?: number
  /** Drag the prefix or a supplied handle. Text and arrow keys remain available. */
  scrub?: boolean | HTMLElement
  onPreview?: (change: NumberChange, source: 'text' | 'step') => void
  onCommit?: (change: NumberChange) => void
  /** Host-specific expressions can finish a transaction instead of a numeric commit. */
  commitExpression?: (text: string) => boolean
}

export class NumberInput extends Control<HTMLInputElement> {
  readonly input: Input
  readonly root: HTMLElement
  private readonly edit: NumberEdit
  private readonly handle?: HTMLElement
  private pointer?: number
  private initial = ''
  private readonly placeholder: string

  constructor(private readonly options: NumberInputOptions) {
    const edit = new NumberEdit(options)
    if (options.element && options.element.type !== 'text') {
      throw new TypeError('Number expressions require a text input')
    }
    if (options.value === undefined && options.element?.value.trim()) {
      if (!edit.preview(options.element.value)) throw new TypeError('Invalid initial number')
      edit.commit()
    }
    const input = new Input({
      ...options, value: undefined,
      onBegin: initial => {
        this.initial = initial
        options.onBegin?.(initial)
      },
      onPreview: text => {
        const change = edit.preview(text)
        if (change) options.onPreview?.(change, 'text')
      },
      onCommit: text => {
        this.release()
        if (!edit.editing) edit.preview(text)
        const change = edit.commit()
        if (change) {
          this.display()
          options.onCommit?.(change)
        } else {
          edit.cancel()
          if (!options.commitExpression?.(text)) {
            this.display()
            input.value = this.initial
            options.onCancel?.()
          }
        }
      },
      onCancel: () => {
        this.release()
        edit.cancel()
        this.display()
        input.value = this.initial
        options.onCancel?.()
      }
    })
    super(input.element)
    this.input = input
    this.root = input.root
    this.edit = edit
    this.placeholder = input.element.placeholder
    this.display()
    const events = { signal: this.lifetime.signal }
    input.element.addEventListener('keydown', event => {
      if (event.isComposing || input.isComposing || event.defaultPrevented || this.disabled || this.element.readOnly) return
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      this.step((event.key === 'ArrowUp' ? 1 : -1) * this.increment(event))
    }, events)
    input.element.addEventListener('blur', () => this.release(), events)
    const handle = options.scrub === true ? input.field?.prefix : options.scrub || undefined
    if (!handle) return
    this.handle = handle
    handle.classList.add('palka-scrub')
    handle.addEventListener('pointerdown', event => {
      if (this.disabled || this.element.readOnly || this.pointer !== undefined || event.button !== 0) return
      event.preventDefault()
      this.focus()
      handle.setPointerCapture(event.pointerId)
      this.pointer = event.pointerId
    }, events)
    handle.addEventListener('pointermove', event => {
      if (event.pointerId === this.pointer && event.movementX) this.step(event.movementX * this.increment(event))
    }, events)
    handle.addEventListener('pointerup', event => {
      if (event.pointerId !== this.pointer) return
      this.release()
      this.input.commit()
    }, events)
    const cancel = (event: PointerEvent) => {
      if (event.pointerId !== this.pointer) return
      this.cancel()
    }
    handle.addEventListener('pointercancel', cancel, events)
    handle.addEventListener('lostpointercapture', cancel, events)
  }

  private increment(event: MouseEvent | KeyboardEvent) {
    const step = this.options.step ?? 1
    if (event.shiftKey) return this.options.largeStep ?? step * 10
    return event.altKey ? this.options.smallStep ?? step : step
  }

  private release() {
    const id = this.pointer
    this.pointer = undefined
    if (id !== undefined && this.handle?.hasPointerCapture(id)) this.handle.releasePointerCapture(id)
  }

  private display() {
    const value = this.value
    this.input.value = typeof value === 'number' ? String(value) : ''
    this.element.placeholder = value === 'mixed' ? this.options.mixedLabel ?? 'Mixed' : this.placeholder
  }

  get field() { return this.input.field }
  get editing() { return this.input.editing }
  commit() { this.input.commit() }
  cancel() {
    this.release()
    this.input.cancel()
  }
  get value() { return this.edit.value }
  set value(value: NumberValue) { this.sync(value) }

  sync(value: NumberValue) {
    if (this.input.editing || !this.edit.sync(value)) return false
    this.display()
    return true
  }

  step(delta: number) {
    if (this.disabled || this.element.readOnly || this.input.isComposing || this.lifetime.signal.aborted) return
    this.input.begin()
    if (!this.input.editing) return
    const change = this.edit.step(delta)
    if (!change) return
    this.display()
    this.options.onPreview?.(change, 'step')
  }

  override destroy() {
    super.destroy()
    this.release()
    this.input.destroy()
  }
}
