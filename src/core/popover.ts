import { FrameScheduler } from './frame.js'
import { placePopover, type Placement, type PopoverPoint, type PopoverRect } from './placement.js'

export type PopoverAnchor = Element | PopoverPoint | PopoverRect | (() => PopoverRect | null)
export type PopoverCloseReason = 'escape' | 'outside' | 'programmatic' | 'anchor-removed' | 'destroy' | 'native'
export interface PopoverOptions {
  content: HTMLElement
  container?: HTMLElement
  mode?: 'auto' | 'manual'
  placement?: Placement
  offset?: number
  padding?: number
  boundary?: Element | (() => PopoverRect)
  focus?: 'none' | 'first' | HTMLElement | (() => HTMLElement | null)
  returnFocus?: HTMLElement
  onOpen?: () => void
  onClose?: (reason: PopoverCloseReason) => void
}

const isElement = (anchor: PopoverAnchor): anchor is Element => 'getBoundingClientRect' in anchor
const properties = ['position', 'top', 'right', 'bottom', 'left', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'box-sizing', 'overflow', 'max-width', 'max-height'] as const

function viewportBounds(doc: Document): PopoverRect {
  const root = doc.documentElement
  const viewport = doc.compatMode === 'CSS1Compat' ? root : doc.body
  const height = viewport.clientHeight
  const width = viewport.clientWidth
  // A stable gutter can shrink the fixed containing block while clientWidth
  // still includes the reserved space. Account for both-edges as well.
  const gutter = doc.defaultView!.getComputedStyle(root).getPropertyValue('scrollbar-gutter')
  if (gutter.indexOf('stable') >= 0) {
    const rect = root.getBoundingClientRect()
    return { x: rect.left + doc.defaultView!.scrollX, y: 0, width: Math.min(width, rect.width), height }
  }
  return { x: 0, y: 0, width, height }
}

/** A non-modal surface. The host owns the content, its semantics and keyboard actions. */
export class Popover {
  readonly element: HTMLElement
  private readonly frames: FrameScheduler
  private anchor?: PopoverAnchor
  private session?: AbortController
  private destroyed = false
  private reason?: PopoverCloseReason
  private restore?: HTMLElement

  constructor(private readonly options: PopoverOptions) {
    this.element = options.content
    this.frames = new FrameScheduler(() => this.position(), this.element.ownerDocument.defaultView!)
  }

  get isOpen() { return !!this.session }
  toggle(anchor: PopoverAnchor) { if (this.isOpen) this.close(); else this.open(anchor) }
  update() { if (this.isOpen) this.frames.request() }

  open(anchor: PopoverAnchor) {
    if (this.destroyed) return
    if (this.isOpen) this.close()
    const el = this.element, doc = el.ownerDocument, win = doc.defaultView!
    const trigger = isElement(anchor) ? anchor : undefined
    if (trigger && !trigger.isConnected) return
    const mounted = !el.isConnected
    if (mounted) (this.options.container ?? trigger?.closest('dialog[open]') ?? doc.body).append(el)
    const previous = el.getAttribute('popover')
    const styles = properties.map(key => [key, el.style.getPropertyValue(key), el.style.getPropertyPriority(key)])
    const mode = this.options.mode ?? 'auto'
    const native = typeof el.showPopover === 'function'
    const hidden = el.hidden
    this.anchor = anchor
    this.restore = this.options.returnFocus ?? (trigger instanceof win.HTMLElement ? trigger :
      doc.activeElement instanceof win.HTMLElement ? doc.activeElement : undefined)
    const session = this.session = new AbortController()
    const signal = session.signal
    const resize = new win.ResizeObserver(() => this.update())
    const removed = new win.MutationObserver(() => {
      if (!el.isConnected || (trigger && !trigger.isConnected)) this.close('anchor-removed')
    })
    signal.addEventListener('abort', () => {
      resize.disconnect()
      removed.disconnect()
      if (mounted) el.remove()
      if (previous === null) el.removeAttribute('popover')
      else el.setAttribute('popover', previous)
      for (const [key, value, priority] of styles) el.style.setProperty(key, value, priority)
      el.hidden = hidden || (!mounted && previous === null)
    }, { once: true })
    el.setAttribute('popover', mode)
    el.hidden = false
    Object.assign(el.style, { position: 'fixed', inset: 'auto', margin: '0', boxSizing: 'border-box', overflow: 'auto' })
    if (native) {
      try {
        const show = el.showPopover as (options?: { source: Element }) => void
        show.call(el, trigger ? { source: trigger } : undefined)
      } catch (error) {
        this.finish('native')
        throw error
      }
      if (!el.matches(':popover-open')) { this.finish('native'); return }
      el.addEventListener('beforetoggle', event => {
        if ((event as ToggleEvent).newState !== 'closed') return
        // Let the browser finish light dismissal and focus restoration first.
        const reason = this.reason ?? 'native'
        win.setTimeout(() => {
          if (this.session === session && !el.matches(':popover-open')) this.finish(reason)
        }, 0)
      }, { signal })
    }
    const hint = (reason: PopoverCloseReason) => {
      this.reason = reason
      win.setTimeout(() => { if (this.session === session) this.reason = undefined }, 0)
    }
    if (mode === 'auto') {
      doc.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.isComposing) return
        if (native) hint('escape')
        else if (!event.defaultPrevented) { event.preventDefault(); this.close('escape') }
      }, { signal, capture: native })
      doc.addEventListener('pointerup', event => {
        if (event.composedPath().indexOf(el) >= 0) return
        if (native) hint('outside')
        else this.close('outside')
      }, { signal, capture: true })
    }
    resize.observe(el)
    if (trigger) resize.observe(trigger)
    if (mode === 'manual') {
      el.closest('dialog')?.addEventListener('close', () => this.close('native'), { signal })
    }
    const boundary = this.options.boundary
    if (boundary && typeof boundary !== 'function') resize.observe(boundary)
    removed.observe(doc, { childList: true, subtree: true })
    win.addEventListener('resize', () => this.update(), { signal })
    doc.addEventListener('scroll', event => {
      if (event.composedPath().indexOf(el) < 0) this.update()
    }, { capture: true, signal })
    this.position()
    if (!this.isOpen) return
    const focus = this.options.focus
    const target = focus === 'first' ? el.querySelector<HTMLElement>(
      'button:enabled, input:enabled:not([type=hidden]), select:enabled, textarea:enabled, a[href], [tabindex]:not([tabindex="-1"])'
    ) : typeof focus === 'function' ? focus() : focus
    if (target && target !== 'none') target.focus({ preventScroll: true })
    this.options.onOpen?.()
  }

  private position() {
    const source = this.anchor
    if (!source) return
    const anchor = typeof source === 'function' ? source() : isElement(source) ? source.getBoundingClientRect() : source
    if (!anchor) { this.close('anchor-removed'); return }
    const el = this.element, win = el.ownerDocument.defaultView!
    const bound = this.options.boundary
    const boundary = typeof bound === 'function' ? bound() : bound?.getBoundingClientRect() ?? viewportBounds(el.ownerDocument)
    const style = el.style
    const options = {
      anchor, boundary, placement: this.options.placement, offset: this.options.offset,
      padding: this.options.padding, rtl: win.getComputedStyle(el).direction === 'rtl'
    }
    // Constrain the cross axis before measuring. Wrapping can change the
    // preferred side and the vertical position even on the first frame.
    const horizontal = /^(left|right)/.test(options.placement ?? '')
    const key = horizontal ? 'maxHeight' : 'maxWidth'
    const limit = placePopover({ ...options, size: { width: 0, height: 0 } })[key] + 'px'
    if (style[key] !== limit) style[key] = limit
    const rect = el.getBoundingClientRect()
    const size = {
      width: rect.width + el.scrollWidth - el.clientWidth,
      height: rect.height + el.scrollHeight - el.clientHeight
    }
    const { x, y, maxWidth, maxHeight } = placePopover({ ...options, size })
    const positions = { left: x, top: y, maxWidth, maxHeight }
    for (const key of ['left', 'top', 'maxWidth', 'maxHeight'] as const) {
      const px = positions[key] + 'px'
      if (style[key] !== px) style[key] = px
    }
  }

  close(reason: PopoverCloseReason = 'programmatic') {
    if (!this.session) return
    const el = this.element
    if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover()
    this.finish(reason)
  }

  private finish(reason: PopoverCloseReason) {
    const session = this.session
    if (!session) return
    this.session = undefined
    this.frames.cancel()
    this.anchor = undefined
    this.reason = undefined
    const restore = this.restore
    this.restore = undefined
    session.abort()
    const doc = this.element.ownerDocument
    if ((reason === 'escape' || reason === 'programmatic') && restore?.isConnected &&
        (doc.activeElement === doc.body || this.element.contains(doc.activeElement))) restore.focus({ preventScroll: true })
    this.options.onClose?.(reason)
  }

  destroy() {
    this.destroyed = true
    this.frames.destroy()
    this.close('destroy')
  }
}
