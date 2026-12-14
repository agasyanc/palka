import { Control } from './control.js'

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  disabled?: boolean
}

export type SelectItem<T extends string = string> = SelectOption<T> | {
  label: string
  disabled?: boolean
  options: readonly SelectOption<T>[]
}

export type SelectOptions<T extends string = string> = (
  | { label: string, hideLabel?: boolean, element?: undefined }
  | { element: HTMLSelectElement, label?: string, hideLabel?: never }
) & {
  options?: readonly SelectItem<T>[]
  value?: T | null
  placeholder?: string
  disabled?: boolean
  onChange?: (value: T, event: Event) => void
}

/** Single selection. Native keyboard navigation, form participation and focus. */
export class Select<T extends string = string> extends Control<HTMLSelectElement> {
  readonly root: HTMLElement
  private readonly placeholder?: HTMLOptionElement

  constructor(options: SelectOptions<T>) {
    const element = options.element ?? document.createElement('select')
    if (element.multiple) throw new TypeError('Expected a single select')
    if ((!options.element || options.label !== undefined) && !options.label?.trim()) {
      throw new TypeError('Expected a non-empty select label')
    }
    super(element, options.disabled)
    element.classList.add('palka-select')
    if (!options.element && !options.hideLabel) {
      this.root = element.ownerDocument.createElement('label')
      this.root.className = 'palka-select-field'
      this.root.append(options.label, element)
    } else {
      this.root = element
      if (options.label) element.setAttribute('aria-label', options.label)
    }
    if (options.placeholder !== undefined) {
      if (element.querySelector('option[value=""]')) throw new TypeError('A placeholder reserves the empty value')
      const empty = element.ownerDocument.createElement('option')
      empty.disabled = true
      empty.textContent = options.placeholder
      empty.value = ''
      element.prepend(empty)
      this.placeholder = empty
    }
    if (options.options) this.setOptions(options.options)
    if (options.value !== undefined) this.sync(options.value)
    else if (this.placeholder) this.sync(null)
    if (!options.element && element.selectedIndex >= 0) element.options[element.selectedIndex].defaultSelected = true
    const change = options.onChange
    if (change) element.addEventListener('change', event => {
      const selected = element.options[element.selectedIndex]
      if (!element.disabled && selected && !selected.matches(':disabled')) change(selected.value as T, event)
    }, { signal: this.lifetime.signal })
  }

  get value(): T | null {
    const selected = this.element.options[this.element.selectedIndex]
    return selected && selected !== this.placeholder ? selected.value as T : null
  }

  set value(value: T | null) { this.sync(value) }

  /** Unknown values clear selection instead of selecting an unrelated option. */
  sync(value: T | null) {
    if (value !== null) {
      if (this.value !== value) this.element.value = value
      if (this.value === value) return true
    }
    this.element.selectedIndex = this.placeholder ? 0 : -1
    return value === null
  }

  /** Keep selection by value, falling back to the placeholder or first enabled item. */
  setOptions(items: readonly SelectItem<T>[]) {
    const previous = this.value
    if (this.placeholder && items.some(item => 'options' in item
      ? item.options.some(child => child.value === '') : item.value === '')) {
      throw new TypeError('A placeholder reserves the empty value')
    }
    updateOptions(this.element, items, this.placeholder ? this.placeholder.nextElementSibling : this.element.firstElementChild)
    if (previous !== null && this.sync(previous) &&
        !this.element.options[this.element.selectedIndex].matches(':disabled')) return
    if (this.placeholder) this.sync(null)
    else {
      const first = this.element.querySelector<HTMLOptionElement>('option:enabled')
      this.element.selectedIndex = first?.index ?? -1
    }
  }
}

// Reuse the native nodes on refresh. Avoid writes for unchanged rows, including
// the common case of thousands of glyphs refreshed while the inspector is open.
function updateOptions(parent: HTMLSelectElement | HTMLOptGroupElement, items: readonly SelectItem[], node: Element | null) {
  for (const item of items) {
    const group = 'options' in item
    const tag = group ? 'optgroup' : 'option'
    if (node?.localName !== tag) {
      const next = parent.ownerDocument.createElement(tag)
      parent.insertBefore(next, node)
      node = next
    }
    if (group) {
      const section = node as HTMLOptGroupElement
      if (section.label !== item.label) section.label = item.label
      if (section.disabled !== !!item.disabled) section.disabled = !!item.disabled
      updateOptions(section, item.options, section.firstElementChild)
    } else {
      const option = node as HTMLOptionElement
      if (option.getAttribute('value') !== item.value) option.value = item.value
      if (option.textContent !== item.label) option.textContent = item.label
      if (option.disabled !== !!item.disabled) option.disabled = !!item.disabled
    }
    node = node.nextElementSibling
  }
  while (node) {
    const next = node.nextElementSibling
    node.remove()
    node = next
  }
}
