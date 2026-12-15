export interface ToolbarOptions {
  element?: HTMLElement
  label: string
  orientation?: 'horizontal' | 'vertical'
}

const items = 'button, a[href], input[type=checkbox], [data-palka-item]'

function available(item: HTMLElement, root: HTMLElement) {
  if (item.matches(':disabled') || item.closest('[hidden], [inert], [aria-hidden=true]')) return false
  for (let node: HTMLElement | null = item; node && node !== root; node = node.parentElement) {
    const style = node.ownerDocument.defaultView?.getComputedStyle(node)
    if (style?.display === 'none' || style?.visibility === 'hidden') return false
  }
  return true
}

function restore(element: HTMLElement, name: string, value: string | null) {
  if (value === null) element.removeAttribute(name)
  else element.setAttribute(name, value)
}

/** A single tab stop for a group of commands. Activation belongs to each control. */
export class Toolbar {
  readonly element: HTMLElement
  private readonly lifetime = new AbortController()
  private readonly observer: MutationObserver
  private readonly original = new Map<string, string | null>()
  private readonly tabs = new Map<HTMLElement, string | null>()
  private enabled: HTMLElement[] = []
  private current?: HTMLElement
  private focused = false

  constructor({ element = document.createElement('div'), label, orientation = 'horizontal' }: ToolbarOptions) {
    if (!label.trim()) throw new TypeError('Expected a toolbar label')
    this.element = element
    const attributes: Record<string, string> = {
      role: 'toolbar', 'aria-label': label, 'aria-orientation': orientation, 'data-palka-toolbar': ''
    }
    for (const name of Object.keys(attributes)) {
      this.original.set(name, element.getAttribute(name))
      element.setAttribute(name, attributes[name])
    }
    const { signal } = this.lifetime
    element.addEventListener('keydown', event => this.navigate(event), { signal })
    element.addEventListener('focusin', event => {
      if (!this.tabs.has(event.target as HTMLElement)) this.refresh()
      const target = event.target as HTMLElement
      this.focused = this.tabs.has(target)
      if (this.focused) this.select(target)
    }, { signal })
    element.addEventListener('focusout', event => {
      // Removing or disabling the current control can blur it before the observer runs.
      if (event.relatedTarget) this.focused = false
      else {
        const previous = this.current
        queueMicrotask(() => {
          if (previous && previous === this.current && element.contains(previous) &&
              element.ownerDocument.activeElement !== previous && available(previous, element)) this.focused = false
        })
      }
    }, { signal })
    this.observer = new MutationObserver(() => this.refresh())
    this.observer.observe(element, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['class', 'style', 'disabled', 'hidden', 'inert', 'aria-hidden', 'href', 'type', 'data-palka-item']
    })
    this.refresh()
  }

  add(item: HTMLElement) {
    this.element.append(item)
    this.refresh()
  }

  separator() {
    const divider = this.element.ownerDocument.createElement('span')
    divider.setAttribute('role', 'separator')
    divider.setAttribute('aria-orientation', this.element.getAttribute('aria-orientation') === 'vertical' ? 'horizontal' : 'vertical')
    this.element.append(divider)
    return divider
  }

  private select(next?: HTMLElement) {
    this.current = next
    for (const item of this.tabs.keys()) {
      const index = item === next ? 0 : -1
      if (item.getAttribute('tabindex') !== String(index)) item.tabIndex = index
    }
  }

  refresh() {
    if (this.lifetime.signal.aborted) return
    const children = Array.from(this.element.querySelectorAll<HTMLElement>(items))
      .filter(item => item.closest('[role=toolbar], [role=menu], [role=listbox]') === this.element)
    for (const [item, value] of this.tabs) {
      if (children.indexOf(item) >= 0) continue
      restore(item, 'tabindex', value)
      this.tabs.delete(item)
    }
    for (const item of children) {
      if (!this.tabs.has(item)) this.tabs.set(item, item.getAttribute('tabindex'))
    }
    const index = this.current ? this.enabled.indexOf(this.current) : 0
    this.enabled = children.filter(item => available(item, this.element))
    const active = this.element.ownerDocument.activeElement
    const focused = this.enabled.find(item => item === active)
    const next = focused ?? (this.current && this.enabled.indexOf(this.current) >= 0 ? this.current
      : this.enabled[Math.max(0, Math.min(index, this.enabled.length - 1))])
    const recover = this.focused && next !== this.current && (active === this.element.ownerDocument.body || active === this.current)
    this.select(next)
    this.focused = !!focused
    if (recover) next?.focus()
  }

  private navigate(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const vertical = this.element.getAttribute('aria-orientation') === 'vertical'
    const forward = vertical ? 'ArrowDown' : 'ArrowRight'
    const back = vertical ? 'ArrowUp' : 'ArrowLeft'
    if ([forward, back, 'Home', 'End'].indexOf(event.key) < 0) return
    const index = this.enabled.indexOf(event.target as HTMLElement)
    if (index < 0) return
    const rtl = !vertical && this.element.ownerDocument.defaultView?.getComputedStyle(this.element).direction === 'rtl'
    const delta = (event.key === forward) !== rtl ? 1 : -1
    const count = this.enabled.length
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : (index + delta + count) % count
    event.preventDefault()
    this.enabled[next].focus()
  }

  destroy() {
    if (this.lifetime.signal.aborted) return
    this.lifetime.abort()
    this.observer.disconnect()
    for (const [item, value] of this.tabs) restore(item, 'tabindex', value)
    for (const [name, value] of this.original) restore(this.element, name, value)
    this.tabs.clear()
    this.enabled = []
    this.current = undefined
  }
}
