/** A control owns its listeners. The application owns placement and removal. */
export abstract class Control<E extends HTMLButtonElement | HTMLInputElement | HTMLSelectElement> {
  protected readonly lifetime = new AbortController()

  protected constructor(readonly element: E, disabled?: boolean) {
    if (disabled !== undefined) element.disabled = disabled
  }

  get disabled() { return this.element.disabled }
  set disabled(value: boolean) { this.element.disabled = value }
  focus(options?: FocusOptions) { this.element.focus(options) }
  destroy() { this.lifetime.abort() }
}
