import { Control } from './control.js'
export * from './slider.js'
export * from './fields.js'
export * from './select.js'
export * from './color_input.js'
export * from './placement.js'
export * from './popover.js'
export * from './menu.js'
export * from './toolbar.js'

interface Existing<E> {
  /** Attach without replacing children or moving the supplied element. */
  element: E
  label?: string
}

type Source<E> = Existing<E> | { element?: undefined, label: string }

export type ButtonOptions = Source<HTMLButtonElement> & {
  disabled?: boolean
  onClick?: (event: MouseEvent) => void
}

function checkLabel(label: string | undefined, required: boolean) {
  if ((required || label !== undefined) && !label?.trim()) throw new TypeError('Expected a non-empty control label')
}

export class Button extends Control<HTMLButtonElement> {
  constructor(options: ButtonOptions) {
    checkLabel(options.label, !options.element)
    const button = options.element ?? document.createElement('button')
    super(button, options.disabled)
    if (!options.element) {
      button.type = 'button'
      button.textContent = options.label
    } else if (options.label) button.setAttribute('aria-label', options.label)
    button.classList.add('palka-button')
    const click = options.onClick
    if (click) button.addEventListener('click', event => {
      if (!button.disabled) click(event)
    }, { signal: this.lifetime.signal })
  }
}

export type ToggleOptions = Source<HTMLButtonElement> & {
  disabled?: boolean
  pressed?: boolean
  /** Let the application accept or reject a request by assigning pressed. */
  controlled?: boolean
  onChange?: (pressed: boolean, event: MouseEvent) => void
}

export class Toggle extends Button {
  constructor({ pressed, controlled, onChange, ...options }: ToggleOptions) {
    super(options)
    this.pressed = pressed ?? this.pressed
    this.element.addEventListener('click', event => {
      if (this.disabled) return
      const next = !this.pressed
      if (!controlled) this.pressed = next
      onChange?.(next, event)
    }, { signal: this.lifetime.signal })
  }

  get pressed() { return this.element.getAttribute('aria-pressed') === 'true' }
  set pressed(value: boolean) { this.element.setAttribute('aria-pressed', String(value)) }
}

export type CheckboxOptions = Source<HTMLInputElement> & {
  checked?: boolean
  indeterminate?: boolean
  disabled?: boolean
  onChange?: (checked: boolean, event: Event) => void
}

let nextId = 0

export class Checkbox extends Control<HTMLInputElement> {
  /** Mount this node. When attaching, the host already supplies the label. */
  readonly root: HTMLElement

  constructor(options: CheckboxOptions) {
    checkLabel(options.label, !options.element)
    const input = options.element ?? document.createElement('input')
    if (options.element && input.type !== 'checkbox') throw new TypeError('Expected a checkbox input')
    super(input, options.disabled)
    if (options.element) {
      this.root = input
      if (options.label) input.setAttribute('aria-label', options.label)
    } else {
      this.root = document.createElement('div')
      this.root.className = 'palka-checkbox'
      input.type = 'checkbox'
      do { input.id = 'palka-checkbox-' + ++nextId } while (document.getElementById(input.id))
      const label = document.createElement('label')
      label.htmlFor = input.id
      label.textContent = options.label
      this.root.append(input, label)
      input.defaultChecked = options.checked ?? false
    }
    input.classList.add('palka-check')
    if (options.checked !== undefined) this.checked = options.checked
    if (options.indeterminate !== undefined) this.indeterminate = options.indeterminate
    const change = options.onChange
    if (change) input.addEventListener('change', event => {
      if (!input.disabled) change(input.checked, event)
    }, { signal: this.lifetime.signal })
  }

  get checked() { return this.element.checked }
  set checked(value: boolean) { this.element.checked = value }
  get indeterminate() { return this.element.indeterminate }
  set indeterminate(value: boolean) { this.element.indeterminate = value }
}

export * from './panel.js'
export * from './dialog.js'
export * from './tabs.js'
export * from './tooltip.js'
export * from './toast.js'
export * from './splitter.js'
