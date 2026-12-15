import type { Notification, NotificationAction, Notifications, NotificationUpdate } from './notifications.js'

export interface ToastOptions extends NotificationUpdate {
  message: string
  closeLabel?: string
  onClose?: () => void
}

/** A single message. Mount in a connected host to start its display clock. */
export class Toast {
  readonly element = document.createElement('div')
  readonly message = document.createElement('div')
  readonly actions = document.createElement('div')
  readonly closeButton = document.createElement('button')
  private readonly lifetime = new AbortController()
  private actionEvents = new AbortController()
  private content: readonly NotificationAction[] = []
  private duration = 6000
  private remaining = 0
  private started = 0
  private timer?: number
  private hovered = false
  private focused = false
  private previous?: HTMLElement
  private mounted = false
  private readonly onClose?: () => void

  constructor(options: ToastOptions) {
    const { element, message, actions, closeButton } = this
    const { signal } = this.lifetime
    this.onClose = options.onClose
    element.className = 'palka-toast'
    element.setAttribute('role', 'group')
    message.className = 'palka-toast-message'
    message.setAttribute('aria-atomic', 'true')
    actions.className = 'palka-toast-actions'
    closeButton.className = 'palka-toast-close'
    closeButton.type = 'button'
    closeButton.textContent = '×'
    closeButton.setAttribute('aria-label', options.closeLabel || 'Dismiss notification')
    closeButton.addEventListener('click', () => this.close(), { signal })
    element.append(message, actions, closeButton)
    element.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return
      this.hovered = true
      this.pause()
    }, { signal })
    element.addEventListener('pointerleave', () => {
      this.hovered = false
      this.resume()
    }, { signal })
    element.addEventListener('focusin', event => {
      const from = event.relatedTarget
      if (from instanceof HTMLElement && !element.contains(from)) this.previous = from
      this.focused = true
      this.pause()
    }, { signal })
    element.addEventListener('focusout', event => {
      if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return
      this.focused = false
      this.resume()
    }, { signal })
    this.update(options)
  }

  mount(parent: HTMLElement = document.body) {
    if (this.lifetime.signal.aborted || this.mounted) return
    if (!parent.isConnected) throw new Error('Mount Toast in a connected container')
    // Expose the live region before its first text mutation.
    const text = this.message.textContent
    this.message.textContent = ''
    parent.append(this.element)
    this.message.textContent = text
    this.mounted = true
    const doc = parent.ownerDocument
    doc.addEventListener('visibilitychange', () => doc.hidden ? this.pause() : this.resume(),
      { signal: this.lifetime.signal })
    this.resume()
  }

  update(patch: NotificationUpdate) {
    if (this.lifetime.signal.aborted) return
    this.pause()
    const type = patch.type ?? this.element.dataset.type ?? 'info'
    this.element.dataset.type = type
    this.message.setAttribute('role', type === 'error' ? 'alert' : 'status')
    if (patch.message !== undefined && this.message.textContent !== patch.message) {
      this.message.textContent = patch.message
    }
    if (patch.actions && patch.actions !== this.content) this.replaceActions(patch.actions)
    this.duration = patch.duration ?? this.duration
    this.remaining = this.duration
    this.resume()
  }

  private replaceActions(actions: readonly NotificationAction[]) {
    const doc = this.element.ownerDocument
    if (this.actions.contains(doc.activeElement)) this.closeButton.focus({ preventScroll: true })
    this.actionEvents.abort()
    this.actionEvents = new AbortController()
    this.content = actions
    this.actions.replaceChildren()
    for (const action of actions) {
      if (action.href !== undefined) {
        const link = doc.createElement('a')
        link.href = action.href
        if (!['https:', 'http:', 'mailto:'].some(protocol => protocol === link.protocol)) continue
        link.textContent = action.label
        this.actions.append(link)
      } else {
        const button = doc.createElement('button')
        button.type = 'button'
        button.textContent = action.label
        button.addEventListener('click', action.onClick, { signal: this.actionEvents.signal })
        this.actions.append(button)
      }
    }
  }

  private pause() {
    if (this.timer === undefined) return
    const win = this.element.ownerDocument.defaultView!
    win.clearTimeout(this.timer)
    this.timer = undefined
    this.remaining = Math.max(0, this.remaining - (win.performance.now() - this.started))
  }

  private resume() {
    const doc = this.element.ownerDocument
    if (!this.mounted || this.timer !== undefined || !this.duration || this.hovered ||
        this.focused || doc.hidden || this.lifetime.signal.aborted) return
    const win = doc.defaultView!
    this.started = win.performance.now()
    this.timer = win.setTimeout(() => this.close(), this.remaining)
  }

  close() {
    if (this.lifetime.signal.aborted) return
    this.destroy()
    this.onClose?.()
  }

  destroy() {
    this.pause()
    this.lifetime.abort()
    this.actionEvents.abort()
    const restore = this.element.contains(this.element.ownerDocument.activeElement)
    this.element.remove()
    if (restore && this.previous?.isConnected) this.previous.focus({ preventScroll: true })
  }
}

export interface ToastRegionOptions {
  notifications: Notifications
  label?: string
  closeLabel?: string
  placement?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
  /** Maximum displayed at once. Pending messages keep their full duration. */
  limit?: number
}

/** Project notifications in insertion order, preserving unchanged controls and timers. */
export class ToastRegion {
  readonly element = document.createElement('div')
  private readonly visible = new Map<string, { item: Notification, toast: Toast }>()
  private stop?: () => void

  constructor(private readonly options: ToastRegionOptions) {
    const { limit, label, placement } = options
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new RangeError('Expected a positive toast limit')
    this.element.className = 'palka-toast-region'
    this.element.dataset.placement = placement ?? 'bottom-right'
    this.element.setAttribute('role', 'region')
    this.element.setAttribute('aria-label', label || 'Notifications')
  }

  mount(parent: HTMLElement = document.body) {
    if (!parent.isConnected) throw new Error('Mount ToastRegion in a connected container')
    parent.append(this.element)
    if (this.stop) return
    this.stop = this.options.notifications.watch('change', () => this.render())
    this.render()
  }

  private render() {
    const { notifications, limit, closeLabel } = this.options
    const items = limit ? notifications.items.slice(0, limit) : notifications.items
    const displayed = new Set(items.map(item => item.id))
    for (const [id, entry] of this.visible) {
      if (!displayed.has(id)) {
        this.visible.delete(id)
        entry.toast.destroy()
      }
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const id = item.id
      const entry = this.visible.get(id)
      if (entry) {
        if (entry.item !== item) {
          entry.item = item
          entry.toast.update(item)
        }
        const before = this.element.children[i]
        if (before !== entry.toast.element) this.element.insertBefore(entry.toast.element, before)
      } else {
        const toast = new Toast({ ...item, closeLabel, onClose: () => {
          const current = this.visible.get(id)
          if (current?.toast === toast) notifications.dismiss(current.item)
        } })
        this.visible.set(id, { item, toast })
        toast.mount(this.element)
      }
    }
  }

  destroy() {
    this.stop?.()
    this.stop = undefined
    for (const entry of this.visible.values()) entry.toast.destroy()
    this.visible.clear()
    this.element.remove()
  }
}
