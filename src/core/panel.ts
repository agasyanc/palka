export interface PanelOptions {
  title: string
  trigger?: HTMLButtonElement
  visible?: boolean
  closable?: boolean
  closeLabel?: string
  /** Supply this to let a layout own visibility. Project changes with panel.visible. */
  onRequestVisible?: (visible: boolean) => void
}

let serial = 0

/** A non-modal region. Positioning and persistence belong to its host. */
export class Panel {
  readonly element = document.createElement('div')
  readonly header = document.createElement('div')
  readonly titleElement = document.createElement('span')
  readonly body = document.createElement('div')
  readonly closeButton: HTMLButtonElement | null = null
  private readonly lifetime = new AbortController()

  constructor(private readonly options: PanelOptions) {
    const { element, header, titleElement, body } = this
    const { trigger, title } = options
    const { signal } = this.lifetime
    const request = (visible: boolean) => {
      if (options.onRequestVisible) options.onRequestVisible(visible)
      else this.visible = visible
    }
    element.className = 'palka-panel'
    element.setAttribute('role', 'region')
    do { element.id = 'palka-panel-' + ++serial } while (document.getElementById(element.id))
    header.className = 'palka-panel-header'
    header.append(titleElement)
    body.className = 'palka-panel-body'
    element.append(header, body)
    if (options.closable !== false) {
      const close = this.closeButton = document.createElement('button')
      close.type = 'button'
      close.className = 'palka-button'
      close.textContent = '×'
      close.addEventListener('click', () => request(false), { signal })
      header.append(close)
    }
    if (trigger) {
      trigger.setAttribute('aria-controls', element.id)
      trigger.addEventListener('click', () => request(!this.visible), { signal })
    }
    this.title = title
    this.visible = options.visible ?? true
  }

  get title() { return this.titleElement.textContent || '' }
  set title(value: string) {
    this.titleElement.textContent = value
    this.element.setAttribute('aria-label', value)
    this.closeButton?.setAttribute('aria-label', this.options.closeLabel || 'Close ' + value)
  }

  get visible() { return !this.element.hidden }
  set visible(value: boolean) {
    const { trigger } = this.options
    const restore = !value && this.element.contains(document.activeElement)
    this.element.hidden = !value
    trigger?.setAttribute('aria-expanded', String(value))
    if (restore) trigger?.focus({ preventScroll: true })
  }

  destroy() {
    this.lifetime.abort()
    const { trigger } = this.options
    if (trigger?.getAttribute('aria-controls') === this.element.id) {
      trigger.removeAttribute('aria-controls')
      trigger.removeAttribute('aria-expanded')
    }
    this.element.remove()
  }
}
