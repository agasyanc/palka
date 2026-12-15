export interface TabsOptions {
  label: string
  orientation?: 'horizontal' | 'vertical'
  activation?: 'automatic' | 'manual'
  onChange?: (id: string | null) => void
}

export interface TabOptions {
  id: string
  label: string
  panel?: HTMLElement
  disabled?: boolean
}

interface Entry {
  id: string
  button: HTMLButtonElement
  panel: HTMLElement
}

let serial = 0

export class Tabs {
  readonly element = document.createElement('div')
  readonly list = document.createElement('div')
  private readonly entries: Entry[] = []
  private readonly lifetime = new AbortController()
  private active?: Entry

  constructor(private readonly options: TabsOptions) {
    if (!options.label.trim()) throw new TypeError('Expected a tab list label')
    const { list } = this
    const { signal } = this.lifetime
    this.element.className = 'palka-tabs'
    this.element.append(list)
    list.className = 'palka-tablist'
    list.setAttribute('role', 'tablist')
    list.setAttribute('aria-label', options.label)
    list.setAttribute('aria-orientation', options.orientation ?? 'horizontal')
    list.addEventListener('click', event => {
      const entry = this.entries.find(item => event.target instanceof Node && item.button.contains(event.target))
      if (entry && !entry.button.disabled) this.activate(entry, true)
    }, { signal })
    list.addEventListener('keydown', event => this.navigate(event), { signal })
    list.addEventListener('focusout', event => {
      if (!(event.relatedTarget instanceof Node && list.contains(event.relatedTarget))) this.rove(this.active)
    }, { signal })
  }

  get selected() { return this.active?.id ?? null }

  add({ id, label, panel = document.createElement('div'), disabled = false }: TabOptions) {
    if (!id || !label.trim() || this.entries.some(item => item.id === id || item.panel === panel)) {
      throw new TypeError('Expected a unique tab id, panel and non-empty label')
    }
    const button = document.createElement('button')
    button.id = 'palka-tab-' + ++serial
    button.type = 'button'
    button.className = 'palka-button palka-tab'
    button.textContent = label
    button.disabled = disabled
    button.tabIndex = -1
    button.setAttribute('role', 'tab')
    button.setAttribute('aria-selected', 'false')
    panel.id ||= button.id + '-panel'
    panel.classList.add('palka-tabpanel')
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', button.id)
    panel.tabIndex = 0
    panel.hidden = true
    button.setAttribute('aria-controls', panel.id)
    const entry = { id, button, panel }
    this.entries.push(entry)
    this.list.append(button)
    this.element.append(panel)
    if (!this.active && !disabled) this.activate(entry, false)
    return entry
  }

  select(id: string) {
    const entry = this.entries.find(item => item.id === id)
    if (!entry || entry.button.disabled) return false
    this.activate(entry, this.list.contains(document.activeElement) || !!this.active?.panel.contains(document.activeElement))
    return true
  }

  remove(id: string) {
    const index = this.entries.findIndex(item => item.id === id)
    if (index < 0) return
    const [entry] = this.entries.splice(index, 1)
    const focused = entry.button === document.activeElement || entry.panel.contains(document.activeElement)
    entry.button.remove()
    entry.panel.remove()
    if (this.active === entry) {
      const next = this.entries.slice(index).find(item => !item.button.disabled)
        ?? this.entries.slice(0, index).reverse().find(item => !item.button.disabled)
      this.activate(next, focused)
    } else if (focused && this.active) this.activate(this.active, true)
  }

  private rove(target?: Entry) {
    for (const item of this.entries) item.button.tabIndex = item === target ? 0 : -1
  }

  private activate(next: Entry | undefined, focus: boolean) {
    const changed = this.active !== next
    if (changed && this.active) {
      this.active.button.setAttribute('aria-selected', 'false')
      this.active.panel.hidden = true
    }
    this.active = next
    this.rove(next)
    if (next) {
      next.button.setAttribute('aria-selected', 'true')
      next.panel.hidden = false
      if (focus) next.button.focus()
    }
    if (changed) this.options.onChange?.(this.selected)
  }

  private navigate(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const enabled = this.entries.filter(item => !item.button.disabled)
    const index = enabled.findIndex(item => item.button === event.target)
    if (index < 0) return
    const vertical = this.options.orientation === 'vertical'
    let next: Entry
    if (event.key === 'Home') next = enabled[0]
    else if (event.key === 'End') next = enabled[enabled.length - 1]
    else {
      const forward = event.key === (vertical ? 'ArrowDown' : 'ArrowRight')
      if (!forward && event.key !== (vertical ? 'ArrowUp' : 'ArrowLeft')) return
      const rtl = !vertical && getComputedStyle(this.list).direction === 'rtl'
      next = enabled[(index + (forward === rtl ? -1 : 1) + enabled.length) % enabled.length]
    }
    event.preventDefault()
    if (this.options.activation === 'manual') {
      this.rove(next)
      next.button.focus()
    } else this.activate(next, true)
  }

  destroy() {
    this.lifetime.abort()
    this.entries.length = 0
    this.active = undefined
    this.element.remove()
  }
}
