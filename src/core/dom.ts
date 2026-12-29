import { getModifiers, PointerTracker, type InputEvent, type InputType, type Modifiers } from 'palka/input'

type NativeInput = MouseEvent | PointerEvent | WheelEvent | KeyboardEvent
type Handler<T, E> = (input: InputEvent<T>, event: E) => void
export type CancelReason = 'pointercancel' | 'blur' | 'dispose' | 'manual' | 'error'

export interface InputMapping<T = unknown> {
  toWorld?(x: number, y: number, event: MouseEvent): { x: number; y: number }
  resolveTarget?(event: MouseEvent): T | undefined
  modifiers?: Modifiers | ((event: NativeInput) => Modifiers)
}

/** Local logical pixels. A keyboard event does not require layout or a camera. */
export function makeInputEvent<T = unknown>(
  type: InputType, event: NativeInput, surface: Element, options: InputMapping<T> = {}
): InputEvent<T> {
  const keys = options.modifiers
  const modifiers = typeof keys === 'function' ? keys(event) : keys ?? getModifiers(event)
  if ('key' in event) {
    return { type, modifiers, key: event.key, code: event.code, repeat: event.repeat,
      screenX: 0, screenY: 0, worldX: 0, worldY: 0 }
  }
  const rect = surface.getBoundingClientRect()
  const screenX = event.clientX - rect.left
  const screenY = event.clientY - rect.top
  const world = options.toWorld?.(screenX, screenY, event)
  const input: InputEvent<T> = {
    type, modifiers, screenX, screenY, worldX: world?.x ?? screenX, worldY: world?.y ?? screenY,
    button: event.button, buttons: event.buttons, movementX: event.movementX, movementY: event.movementY
  }
  if (options.resolveTarget) input.target = options.resolveTarget(event)
  if ('pointerId' in event) {
    input.pointerId = event.pointerId
    input.pointerType = event.pointerType
    input.pressure = event.pressure
  }
  if ('deltaX' in event) {
    input.deltaX = event.deltaX
    input.deltaY = event.deltaY
  }
  return input
}

export interface DomInputOptions<T = unknown> extends InputMapping<T> {
  dragThreshold?: number
  accept?(input: InputEvent<T>, event: PointerEvent): boolean
  capture?(input: InputEvent<T>, event: PointerEvent): boolean
  pointerdown?: Handler<T, PointerEvent>
  pointermove?: Handler<T, PointerEvent>
  pointerstartdrag?: Handler<T, PointerEvent>
  pointerdrag?: Handler<T, PointerEvent>
  pointerup?: Handler<T, PointerEvent>
  pointercancel?(reason: CancelReason): void
  dblclick?: Handler<T, MouseEvent>
  wheel?: Handler<T, WheelEvent>
  contextmenu?: Handler<T, MouseEvent>
}

/** One surface and one exclusive gesture. The host chooses how to consume events. */
export class DomInput<T = unknown> {
  private lifecycle?: AbortController
  private readonly tracker: PointerTracker<InputEvent<T>>

  constructor(private surface: Element, private options: DomInputOptions<T>) {
    this.tracker = new PointerTracker(options)
  }

  get pointer(): Pick<PointerTracker<InputEvent<T>>, 'active' | 'pointerId' | 'start' | 'current' | 'dragging'> {
    return this.tracker
  }

  attach(parent?: AbortSignal): void {
    if (this.lifecycle || parent?.aborted) return
    const controller = this.lifecycle = new AbortController()
    const { signal } = controller
    const { surface, options, tracker } = this
    const view = surface.ownerDocument.defaultView
    parent?.addEventListener('abort', () => this.dispose(), { signal, once: true })
    const listen = <K extends keyof GlobalEventHandlersEventMap>(
      name: K, handler: (e: GlobalEventHandlersEventMap[K]) => void
    ) => surface.addEventListener(name, handler as EventListener, { signal, passive: false })

    const gestures = options.pointerdown || options.pointerup || options.pointerstartdrag || options.pointerdrag
    if (gestures) {
      listen('pointerdown', e => this.down(e))
      listen('pointerup', e => this.up(e))
      listen('pointercancel', e => { if (tracker.owns(e.pointerId)) this.cancel('pointercancel') })
      // Capture may be lost to an overlay before the actual release.
      view?.addEventListener('pointerup', e => {
        if (tracker.owns(e.pointerId) && e.composedPath().indexOf(surface) < 0) this.up(e)
      }, { signal, capture: true })
      view?.addEventListener('pointercancel', e => {
        if (tracker.owns(e.pointerId)) this.cancel('pointercancel')
      }, { signal, capture: true })
      view?.addEventListener('blur', () => this.cancel('blur'), { signal })
    }
    if (options.pointermove || gestures) {
      listen('pointermove', e => this.move(e))
    }
    if (options.wheel) listen('wheel', e => options.wheel!(makeInputEvent('wheel', e, surface, options), e))
    if (options.dblclick) listen('dblclick', e => {
      if (!tracker.active) options.dblclick!(makeInputEvent('dblclick', e, surface, options), e)
    })
    if (options.contextmenu) listen('contextmenu', e => options.contextmenu!(makeInputEvent('contextmenu', e, surface, options), e))
  }

  private down(e: PointerEvent): void {
    const { surface, options, tracker } = this
    if (tracker.active) return
    const input = makeInputEvent('pointerdown', e, surface, options)
    if (options.accept ? !options.accept(input, e) : e.button !== 0) return
    if (!this.lifecycle || !tracker.down(input)) return
    try {
      if (options.capture?.(input, e) !== false) surface.setPointerCapture(e.pointerId)
      options.pointerdown?.(input, e)
    } catch (error) {
      if (tracker.start === input) this.cancel('error')
      throw error
    }
  }

  private move(e: PointerEvent): void {
    const { surface, tracker, options } = this
    if (tracker.active && !tracker.owns(e.pointerId)) return
    if (tracker.active && e.buttons === 0) this.up(e)
    if (!this.lifecycle) return
    if (!tracker.active) {
      options.pointermove?.(makeInputEvent('pointermove', e, surface, options), e)
      return
    }
    const start = tracker.start
    try {
      const drag = makeInputEvent('pointerdrag', e, surface, options)
      const phase = tracker.move(drag)
      if (phase === 'start') options.pointerstartdrag?.({ ...drag, type: 'pointerstartdrag' }, e)
      if (tracker.current === drag && tracker.dragging) options.pointerdrag?.(drag, e)
    } catch (error) {
      if (tracker.start === start) this.cancel('error')
      throw error
    }
  }

  private release(id: number): void {
    if (this.surface.hasPointerCapture(id)) this.surface.releasePointerCapture(id)
  }

  private up(e: PointerEvent): void {
    if (!this.tracker.owns(e.pointerId)) return
    let input: InputEvent<T>
    try {
      input = makeInputEvent('pointerup', e, this.surface, this.options)
    } catch (error) {
      this.cancel('error')
      throw error
    }
    if (!this.tracker.up(e.pointerId)) return
    this.release(e.pointerId)
    this.options.pointerup?.(input, e)
  }

  cancel(reason: CancelReason = 'manual'): void {
    const id = this.tracker.pointerId
    if (id === null) return
    this.tracker.cancel()
    this.release(id)
    this.options.pointercancel?.(reason)
  }

  dispose(): void {
    this.lifecycle?.abort()
    this.lifecycle = undefined
    this.cancel('dispose')
  }
}

export { observeSurface, surfaceMetrics, type SurfaceMetrics } from './surface.js'

export type KeyboardFocus = 'surface' | 'field' | 'text' | 'control'

/** Classify the original target first, including widgets inside open shadow roots. */
export function keyboardFocus(event: Event, textInput?: HTMLElement): KeyboardFocus {
  const target = event.composedPath?.()[0] ?? event.target
  const element = target as HTMLElement | null
  const doc = element?.ownerDocument ?? textInput?.ownerDocument ?? globalThis.document
  const active = doc?.activeElement as HTMLElement | null
  for (const node of [element, active]) {
    if (!node) continue
    if (node === textInput) return 'text'
    if (node.isContentEditable || node.matches?.('input,textarea,select,[role="textbox"],[role="combobox"],[role="spinbutton"]')) return 'field'
    if (node.closest?.('button,a[href],summary,[role="button"],[role="toolbar"],[role="menu"],[role="slider"],[role="listbox"]')) return 'control'
  }
  return 'surface'
}

export function composingKey(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229 || event.key === 'Process' ||
    event.key === 'Dead' || !!event.getModifierState?.('AltGraph')
}

export interface DomKeyboardOptions {
  textInput?: HTMLTextAreaElement | { readonly element: HTMLTextAreaElement, readonly isComposing: boolean }
  keydown(event: KeyboardEvent, focus: KeyboardFocus): void
  keyup?(event: KeyboardEvent, focus: KeyboardFocus): void
  /** Release held keys before a focused widget can stop propagation. */
  release?(event: KeyboardEvent): boolean
  cancel?(): void
}

/** One listener per event path, including a dedicated text input outside the root. */
export class DomKeyboard {
  private lifetime?: AbortController

  constructor(private readonly root: Window | HTMLElement, private readonly options: DomKeyboardOptions) {}

  attach(signal?: AbortSignal): void {
    if (this.lifetime || signal?.aborted) return
    const lifetime = this.lifetime = new AbortController()
    const input = this.options.textInput
    const source = input && 'element' in input ? input : undefined
    const textInput = input && 'element' in input ? input.element : input
    const view = (this.root as HTMLElement).ownerDocument?.defaultView ?? this.root
    const events = { signal: lifetime.signal }
    let composing = false
    const route = (event: Event) => {
      const e = event as KeyboardEvent
      if (textInput && e.target === textInput && e.currentTarget !== textInput) return
      if (e.defaultPrevented || composingKey(e) || ((source?.isComposing ?? composing) && e.target === textInput)) return
      const focus = keyboardFocus(e, textInput)
      if (e.type === 'keydown') this.options.keydown(e, focus)
      else this.options.keyup?.(e, focus)
    }
    for (const type of ['keydown', 'keyup']) {
      this.root.addEventListener(type, route, events)
      textInput?.addEventListener(type, route, events)
    }
    if (textInput && !source) {
      textInput.addEventListener('compositionstart', () => { composing = true }, events)
      textInput.addEventListener('compositionend', () => { composing = false }, events)
      textInput.addEventListener('blur', () => { composing = false }, events)
    }
    view.addEventListener('keyup', e => {
      if (this.options.release?.(e as KeyboardEvent)) e.preventDefault()
    }, { ...events, capture: true })
    view.addEventListener('blur', () => this.options.cancel?.(), events)
    signal?.addEventListener('abort', () => this.destroy(), { ...events, once: true })
  }

  destroy(): void {
    if (!this.lifetime) return
    this.lifetime.abort()
    this.lifetime = undefined
    this.options.cancel?.()
  }
}

export { DomCursor } from './dom_cursor.js'
export * from './pointer_drag.js'
