export type TextEdit = 'deleteContentBackward' | 'deleteContentForward' | 'insertLineBreak' |
  'insertParagraph' | 'historyUndo' | 'historyRedo'

export interface TextInputOptions {
  /** A dedicated, empty textarea mounted and styled by the host. */
  element?: HTMLTextAreaElement
  label?: string
  onText(text: string): void
  /** Mobile keyboards can request edits without sending a usable keydown. */
  onEdit?(edit: TextEdit): boolean
  onCompositionStart?(): void
  onCompositionUpdate?(draft: string): void
  onCompositionEnd?(result: string): void
}

/** Transient browser text buffer. Document selection and layout belong to the host. */
export class TextInput {
  readonly element: HTMLTextAreaElement
  private readonly lifetime = new AbortController()
  private composing = false
  private discarded = false
  private readonly originalPosition: [string, string]

  constructor(private readonly options: TextInputOptions) {
    const field = this.element = options.element ?? document.createElement('textarea')
    if (field.value) throw new Error('TextInput requires an empty textarea')
    this.originalPosition = [field.style.left, field.style.top]
    if (!options.element) {
      field.tabIndex = -1
      field.setAttribute('aria-label', options.label ?? 'Edit text')
      field.autocomplete = 'off'
      field.autocapitalize = 'off'
      field.spellcheck = false
      field.setAttribute('autocorrect', 'off')
      Object.assign(field.style, {
        position: 'absolute', top: '0px', left: '0px', width: '1px', height: '1px',
        minWidth: '0', minHeight: '0', padding: '0', margin: '0', border: '0',
        fontSize: '16px', opacity: '0', pointerEvents: 'none', resize: 'none', overflow: 'hidden'
      })
    }
    const events = { signal: this.lifetime.signal }
    field.addEventListener('compositionstart', () => {
      this.discarded = false
      this.composing = true
      options.onCompositionStart?.()
    }, events)
    field.addEventListener('compositionupdate', e => {
      if (this.composing) options.onCompositionUpdate?.(e.data)
    }, events)
    field.addEventListener('compositionend', e => {
      const active = this.composing
      this.composing = false
      const value = field.value || e.data
      field.value = ''
      if (!active) return
      if (value) options.onText(value)
      options.onCompositionEnd?.(value)
    }, events)
    field.addEventListener('beforeinput', e => {
      if (e.defaultPrevented || !e.cancelable || e.isComposing || this.composing) return
      switch (e.inputType) {
        case 'deleteContentBackward': case 'deleteContentForward':
        case 'insertLineBreak': case 'insertParagraph':
        case 'historyUndo': case 'historyRedo':
          if (options.onEdit?.(e.inputType)) e.preventDefault()
      }
    }, events)
    field.addEventListener('input', event => {
      const e = event as InputEvent
      if (this.composing || e.isComposing) return
      const value = field.value
      field.value = ''
      if (this.discarded && (e.inputType === 'insertCompositionText' || e.inputType === 'insertFromComposition')) return
      this.discarded = false
      if (value) options.onText(value)
    }, events)
    field.addEventListener('blur', () => this.reset(), events)
  }

  get isComposing(): boolean { return this.composing }
  get focused(): boolean { return this.element.matches(':focus') }

  attach(host: HTMLElement): void {
    if (!this.lifetime.signal.aborted && !this.options.element) host.appendChild(this.element)
  }

  focus(): void {
    if (!this.lifetime.signal.aborted && !this.focused) this.element.focus({ preventScroll: true })
  }

  blur(): void {
    if (this.lifetime.signal.aborted) return
    this.reset()
    if (this.focused) this.element.blur()
  }

  /** Discard a pending composition before changing the editing target. */
  reset(): void {
    if (this.lifetime.signal.aborted) return
    this.element.value = ''
    if (!this.composing) return
    this.composing = false
    this.discarded = true
    this.options.onCompositionEnd?.('')
  }

  /** Position relative to the containing block, in logical CSS pixels. */
  position(x: number, y: number): void {
    if (this.lifetime.signal.aborted || !Number.isFinite(x) || !Number.isFinite(y)) return
    const { style } = this.element
    const left = Math.round(x) + 'px', top = Math.round(y) + 'px'
    if (style.left !== left) style.left = left
    if (style.top !== top) style.top = top
  }

  destroy(): void {
    if (this.lifetime.signal.aborted) return
    this.blur()
    this.lifetime.abort()
    if (!this.options.element) this.element.remove()
    else [this.element.style.left, this.element.style.top] = this.originalPosition
  }
}
