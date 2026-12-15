export interface DialogOptions {
  title: string
  closable?: boolean
  closeLabel?: string
  backdropClose?: boolean
  onOpen?: () => void
  onClose?: () => void
}

/** Native modal. An explicitly mounted dialog stays mounted between sessions. */
export class Dialog {
  readonly element = document.createElement('dialog')
  readonly header = document.createElement('div')
  readonly titleElement = document.createElement('h2')
  readonly closeButton: HTMLButtonElement | null = null
  readonly body = document.createElement('div')
  readonly footer = document.createElement('div')
  private readonly lifetime = new AbortController()
  private mountedByDialog = false
  private active = false

  constructor(private readonly options: DialogOptions) {
    const { element, header, titleElement, body, footer } = this
    const { signal } = this.lifetime
    element.className = 'palka-dialog'
    element.setAttribute('aria-modal', 'true')
    this.title = options.title
    header.className = 'palka-dialog-header'
    header.append(titleElement)
    body.className = 'palka-dialog-body'
    footer.className = 'palka-dialog-footer'
    element.append(header, body, footer)
    if (options.closable !== false) {
      const close = this.closeButton = document.createElement('button')
      close.type = 'button'
      close.className = 'palka-button'
      close.textContent = '×'
      close.setAttribute('aria-label', options.closeLabel || 'Close dialog')
      close.addEventListener('click', () => this.close(), { signal })
      header.append(close)
    } else {
      element.addEventListener('cancel', event => event.preventDefault(), { signal })
    }
    if (options.backdropClose ?? options.closable !== false) {
      element.addEventListener('pointerdown', event => {
        if (event.target !== element || event.button !== 0) return
        const rect = element.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) this.close()
      }, { signal })
    }
    // A native close event may arrive after a subsequent showModal().
    element.addEventListener('close', () => this.finish(), { signal })
  }

  get title() { return this.titleElement.textContent || '' }
  set title(value: string) {
    this.titleElement.textContent = value
    this.element.setAttribute('aria-label', value || 'Dialog')
  }

  get isOpen() { return this.element.open }

  open(parent: HTMLElement = document.body) {
    if (this.isOpen || this.lifetime.signal.aborted) return
    this.finish()
    if (this.isOpen || this.lifetime.signal.aborted) return
    this.mountedByDialog = !this.element.isConnected
    if (this.mountedByDialog) parent.append(this.element)
    this.element.showModal()
    this.active = true
    this.options.onOpen?.()
  }

  close() {
    if (this.isOpen) this.element.close()
    this.finish()
  }

  private finish() {
    if (!this.active || this.isOpen) return
    this.active = false
    if (this.mountedByDialog) this.element.remove()
    this.options.onClose?.()
  }

  destroy() {
    this.lifetime.abort()
    this.close()
    this.element.remove()
  }
}
