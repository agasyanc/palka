import { Popover, type PopoverAnchor, type PopoverOptions } from './popover.js'

export interface MenuItem {
  label: string
  shortcut?: string
  disabled?: boolean
  action?: () => void | Promise<void>
  children?: MenuItems
}
export type MenuEntry = MenuItem | { divider: true }
export type MenuItems = readonly MenuEntry[] | (() => readonly MenuEntry[])
export interface MenuOptions extends Pick<PopoverOptions, 'container' | 'boundary' | 'placement' | 'offset' | 'returnFocus' | 'onClose' | 'onOpen'> {
  label: string
  items: MenuItems
  classes?: Partial<Record<'menu' | 'item' | 'disabled' | 'shortcut' | 'divider', string>>
  onError?: (error: unknown) => void
}

let serial = 0

/** One command list. Each opening reads the current commands from the host. */
export class Menu {
  readonly element: HTMLDivElement
  protected readonly lifetime = new AbortController()
  private readonly popup: Popover
  private buttons: HTMLButtonElement[] = []
  private child?: Menu
  private parent?: Menu
  private prefix = ''
  private typedAt = 0

  constructor(private readonly options: MenuOptions) {
    const doc = (options.container ?? options.returnFocus)?.ownerDocument ?? document
    const el = this.element = doc.createElement('div')
    el.id = 'palka-menu-' + ++serial
    el.className = options.classes?.menu ?? 'palka-menu'
    el.setAttribute('role', 'menu')
    el.setAttribute('aria-label', options.label)
    el.addEventListener('keydown', e => this.keydown(e), { signal: this.lifetime.signal })
    el.addEventListener('keyup', e => e.stopPropagation(), { signal: this.lifetime.signal })
    this.popup = new Popover({
      ...options, content: el,
      onClose: reason => {
        this.child?.destroy()
        this.buttons = []
        this.prefix = ''
        el.replaceChildren()
        options.onClose?.(reason)
      }
    })
  }

  get isOpen() { return this.popup.isOpen }
  close() { this.popup.close() }
  update() { this.popup.update(); this.child?.update() }
  destroy() { this.lifetime.abort(); this.popup.destroy() }

  open(anchor: PopoverAnchor, last = false) {
    if (this.lifetime.signal.aborted) return
    this.close()
    const { items, classes } = this.options
    const doc = this.element.ownerDocument
    let divider = false
    for (const entry of typeof items === 'function' ? items() : items) {
      if ('divider' in entry) { divider = !!this.buttons.length; continue }
      if (divider) {
        const line = doc.createElement('div')
        line.className = classes?.divider ?? 'palka-menu-divider'
        line.setAttribute('role', 'separator')
        this.element.append(line)
        divider = false
      }
      const button = doc.createElement('button')
      this.buttons.push(button)
      button.type = 'button'
      button.tabIndex = -1
      button.setAttribute('role', 'menuitem')
      button.className = classes?.item ?? 'palka-menu-item'
      const disabled = entry.disabled || (!entry.action && !entry.children)
      if (disabled) {
        button.setAttribute('aria-disabled', 'true')
        if (classes?.disabled) button.className += ' ' + classes.disabled
      }
      const label = doc.createElement('span')
      label.textContent = entry.label
      button.append(label)
      if (entry.children) {
        button.setAttribute('aria-haspopup', 'menu')
        button.setAttribute('aria-expanded', 'false')
      }
      if (entry.shortcut || entry.children) {
        const hint = doc.createElement('span')
        hint.className = classes?.shortcut ?? 'palka-menu-shortcut'
        hint.setAttribute('aria-hidden', 'true')
        hint.textContent = entry.children ? '›' : entry.shortcut!
        button.append(hint)
      }
      button.onfocus = () => {
        if (button.getAttribute('aria-expanded') !== 'true') this.child?.close()
      }
      button.onclick = async () => {
        if (disabled || !this.isOpen || !this.element.contains(button)) return
        if (entry.children) return this.expand(button, entry)
        this.dismiss()
        try { await entry.action?.() }
        catch (error) {
          if (!this.options.onError) throw error
          this.options.onError(error)
        }
      }
      this.element.append(button)
    }
    if (!this.buttons.length) return
    this.popup.open(anchor)
    if (this.isOpen) this.focus(last ? this.buttons.length - 1 : 0)
    else { this.buttons = []; this.element.replaceChildren() }
  }

  private get rtl() {
    return this.element.ownerDocument.defaultView!.getComputedStyle(this.element).direction === 'rtl'
  }

  private expand(button: HTMLButtonElement, entry: MenuItem) {
    if (this.child && button.getAttribute('aria-expanded') === 'true') return this.child.focus(0)
    this.child?.close()
    const child = new Menu({
      ...this.options, label: entry.label, items: entry.children!, container: this.element,
      returnFocus: button, placement: this.rtl ? 'left-start' : 'right-start', offset: 0,
      onOpen: () => button.setAttribute('aria-expanded', 'true'),
      onClose: () => {
        button.setAttribute('aria-expanded', 'false')
        this.child = undefined
      }
    })
    child.parent = this
    child.open(button)
    if (child.isOpen) this.child = child
    else child.destroy()
  }

  private focus(index: number) {
    const n = this.buttons.length
    if (n) this.buttons[(index + n) % n].focus()
  }

  private dismiss() {
    if (this.parent) this.parent.dismiss()
    else this.close()
  }

  private keydown(event: KeyboardEvent) {
    event.stopPropagation()
    if (event.defaultPrevented || event.isComposing) return
    const key = event.key
    if (key === 'Tab') { this.dismiss(); return }
    if (key === 'Escape') { event.preventDefault(); this.close(); return }
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const index = this.buttons.indexOf(event.target as HTMLButtonElement)
    const button = this.buttons[index]
    if (!button) return
    if (key === 'ArrowDown') this.focus(index + 1)
    else if (key === 'ArrowUp') this.focus(index - 1)
    else if (key === 'Home') this.focus(0)
    else if (key === 'End') this.focus(-1)
    else if (key === 'ArrowRight' || key === 'ArrowLeft') {
      if ((key === 'ArrowRight') !== this.rtl) {
        if (button.hasAttribute('aria-haspopup')) button.click()
      } else if (this.parent) this.close()
    } else if (key.length === 1 && key !== ' ') {
      const now = event.timeStamp
      const letter = key.toLocaleLowerCase()
      this.prefix = now - this.typedAt > 600 || this.prefix === letter ? letter : this.prefix + letter
      this.typedAt = now
      const n = this.buttons.length
      for (let i = 0; i < n; i++) {
        const next = (index + i + (this.prefix.length === 1 ? 1 : 0)) % n
        if (this.buttons[next].firstElementChild!.textContent!.toLocaleLowerCase().startsWith(this.prefix)) {
          this.focus(next)
          break
        }
      }
    } else return // Native buttons handle Enter and Space.
    event.preventDefault()
  }
}

export class MenuButton extends Menu {
  constructor(readonly trigger: HTMLButtonElement, options: MenuOptions) {
    super({ ...options, returnFocus: trigger, onOpen: () => {
      trigger.setAttribute('aria-expanded', 'true')
      options.onOpen?.()
    }, onClose: reason => {
      trigger.setAttribute('aria-expanded', 'false')
      options.onClose?.(reason)
    } })
    const signal = this.lifetime.signal
    for (const [key, value] of [['aria-haspopup', 'menu'], ['aria-expanded', 'false']]) {
      const old = trigger.getAttribute(key)
      trigger.setAttribute(key, value)
      signal.addEventListener('abort', () => {
        if (old === null) trigger.removeAttribute(key)
        else trigger.setAttribute(key, old)
      })
    }
    trigger.addEventListener('click', e => {
      e.preventDefault()
      if (this.isOpen) this.close()
      else this.open(trigger)
    }, { signal })
    trigger.addEventListener('keydown', e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      e.stopPropagation()
      this.open(trigger, e.key === 'ArrowUp')
    }, { signal })
  }

  override destroy() { this.close(); super.destroy() }
}

/** Bind a focusable surface, or let an editor dispatch its own coordinates. */
export class ContextMenu extends Menu {
  constructor(options: MenuOptions & { target?: HTMLElement }) {
    const { target } = options
    super({ ...options, returnFocus: options.returnFocus ?? target,
      container: options.container ?? target?.closest('dialog') ?? undefined })
    if (!target) return
    const signal = this.lifetime.signal
    target.addEventListener('contextmenu', e => {
      if (e.defaultPrevented) return
      e.preventDefault()
      this.openAt(e.clientX, e.clientY)
    }, { signal })
    target.addEventListener('keydown', e => {
      if (e.defaultPrevented || !(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return
      e.preventDefault()
      e.stopPropagation()
      this.open(target)
    }, { signal })
  }

  openAt(x: number, y: number) { this.open({ x, y }) }
}
