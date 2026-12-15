import { Popover } from './popover.js'
import type { Placement } from './placement.js'

export interface TooltipOptions {
  trigger: HTMLElement
  text: string
  shortcut?: string
  placement?: Placement
  /** Hover delay in milliseconds. Keyboard focus opens immediately. */
  delay?: number
}

let serial = 0
const active = new WeakMap<Document, Tooltip>()

/** Non-interactive help. The trigger retains its own accessible name. */
export class Tooltip {
  readonly element: HTMLDivElement
  private readonly trigger: HTMLElement
  private readonly popover: Popover
  private readonly lifetime = new AbortController()
  private readonly delay: number
  private readonly originalTitle: string | null
  private timer?: number
  private session?: AbortController
  private focused = false
  private hovering = false
  private pointerFocus = false

  constructor(options: TooltipOptions) {
    const trigger = this.trigger = options.trigger
    const doc = trigger.ownerDocument
    const { signal } = this.lifetime
    this.delay = options.delay ?? 500
    this.originalTitle = trigger.getAttribute('title')
    trigger.removeAttribute('title')
    const el = this.element = doc.createElement('div')
    do { el.id = 'palka-tooltip-' + ++serial } while (doc.getElementById(el.id))
    el.className = 'palka-tooltip'
    el.setAttribute('role', 'tooltip')
    this.popover = new Popover({
      content: el, mode: 'manual', focus: 'none', placement: options.placement ?? 'top',
      offset: 6, onClose: () => this.detach()
    })
    this.update(options.text, options.shortcut)
    trigger.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch' || event.buttons) return
      this.hovering = true
      this.cancelTimer()
      const current = active.get(doc)
      if (current || !this.delay) this.open()
      else this.timer = doc.defaultView!.setTimeout(() => this.open(), this.delay)
    }, { signal })
    el.addEventListener('pointerenter', () => {
      this.hovering = true
      this.cancelTimer()
    }, { signal })
    const leave = () => {
      this.hovering = this.pointerFocus = false
      this.cancelTimer()
      // Allow the pointer to cross the gap between the trigger and the bubble.
      if (!this.focused && this.isOpen) this.timer = doc.defaultView!.setTimeout(() => this.close(), 150)
    }
    trigger.addEventListener('pointerleave', leave, { signal })
    el.addEventListener('pointerleave', leave, { signal })
    trigger.addEventListener('pointerdown', () => {
      this.pointerFocus = true
      this.close()
    }, { signal })
    for (const type of ['pointerup', 'pointercancel', 'click']) {
      trigger.addEventListener(type, () => { this.pointerFocus = false; this.close() }, { signal })
    }
    trigger.addEventListener('focus', () => {
      if (this.pointerFocus || !trigger.matches(':focus-visible')) return
      this.focused = true
      this.open()
    }, { signal })
    trigger.addEventListener('blur', () => {
      this.focused = this.pointerFocus = false
      if (!this.hovering) this.close()
    }, { signal })
  }

  get isOpen() { return this.popover.isOpen }

  update(text: string, shortcut?: string) {
    this.element.textContent = text
    if (shortcut) {
      const key = this.element.ownerDocument.createElement('kbd')
      key.textContent = shortcut
      this.element.append(' ', key)
    }
    if (!text.trim()) this.close()
    else this.popover.update()
  }

  open() {
    this.cancelTimer()
    const { trigger, element } = this
    if (this.isOpen || this.lifetime.signal.aborted || !trigger.isConnected ||
        !element.textContent?.trim() || !trigger.getClientRects().length) return
    const doc = trigger.ownerDocument
    active.get(doc)?.close()
    this.popover.open(trigger)
    if (!this.isOpen) return
    active.set(doc, this)
    const previous = trigger.getAttribute('aria-describedby')
    trigger.setAttribute('aria-describedby', previous ? previous + ' ' + element.id : element.id)
    const { signal } = this.session = new AbortController()
    doc.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation()
      this.close()
    }, { signal, capture: true })
    doc.addEventListener('pointerdown', () => this.close(), { signal, capture: true })
    doc.addEventListener('focusin', event => {
      if (event.target !== trigger) this.close()
    }, { signal })
    doc.defaultView!.addEventListener('blur', () => this.close(), { signal })
  }

  private cancelTimer() {
    this.trigger.ownerDocument.defaultView!.clearTimeout(this.timer)
    this.timer = undefined
  }

  private detach() {
    this.cancelTimer()
    this.hovering = this.focused = false
    this.session?.abort()
    this.session = undefined
    const { trigger } = this
    const doc = trigger.ownerDocument
    if (active.get(doc) === this) active.delete(doc)
    const ids = (trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== this.element.id)
    if (ids.length) trigger.setAttribute('aria-describedby', ids.join(' '))
    else trigger.removeAttribute('aria-describedby')
  }

  close() {
    this.cancelTimer()
    this.popover.close('outside')
  }

  destroy() {
    if (this.lifetime.signal.aborted) return
    this.lifetime.abort()
    this.cancelTimer()
    this.popover.destroy()
    if (this.originalTitle !== null && !this.trigger.hasAttribute('title')) this.trigger.title = this.originalTitle
  }
}
