export interface PointerDragOptions {
  move(event: PointerEvent): void
  commit(event: PointerEvent): void
  cancel(): void
  modifiers?(event: KeyboardEvent): void
  lostCapture?: 'cancel' | 'await-release'
}

/** Start on pointerdown. The returned function disposes without notifying the host. */
export function pointerDrag(handle: HTMLElement, down: PointerEvent, callbacks: PointerDragOptions) {
  const win = handle.ownerDocument.defaultView!
  const id = down.pointerId
  try { handle.setPointerCapture(id) } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
  }
  const life = new AbortController()
  const options = { signal: life.signal, capture: true }
  let frame: number | undefined
  function dispose() {
    if (life.signal.aborted) return
    life.abort()
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id)
  }
  function cancel() {
    dispose()
    callbacks.cancel()
  }
  const abort = (e: PointerEvent) => { if (e.pointerId === id) cancel() }
  win.addEventListener('pointerdown', abort, options)
  win.addEventListener('pointercancel', abort, options)
  win.addEventListener('pointermove', e => {
    if (e.pointerId === id) callbacks.move(e)
  }, options)
  win.addEventListener('pointerup', e => {
    if (e.pointerId !== id) return
    dispose()
    callbacks.commit(e)
  }, options)
  handle.addEventListener('lostpointercapture', e => {
    if (e.pointerId !== id || e.target !== handle) return
    if (callbacks.lostCapture === 'cancel') return cancel()
    // A queued release may target the underlying canvas.
    if (!(e.buttons & 1) && frame === undefined) frame = win.requestAnimationFrame(cancel)
  }, options)
  win.addEventListener('blur', cancel, options)
  win.addEventListener('resize', cancel, options)
  for (const type of ['keydown', 'keyup'] as const) {
    win.addEventListener(type, e => {
      if (e.key === 'Escape' && type === 'keydown') {
        e.preventDefault()
        e.stopImmediatePropagation()
        cancel()
      } else if (e.key === 'Shift' || e.key === 'Alt') callbacks.modifiers?.(e)
    }, options)
  }
  return dispose
}
