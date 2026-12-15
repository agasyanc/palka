/** Install synchronously. Return an optional cleanup for resources without signal support. */
export type Extension<Context> = (context: Context, signal: AbortSignal) => void | (() => void)

/** A lifetime for editor bindings. The application owns the context. */
export class EditorSession<Context> {
  private readonly lifetime = new AbortController()
  private readonly removers = new Set<() => void>()

  constructor(readonly context: Context) {}

  get signal(): AbortSignal { return this.lifetime.signal }

  use(extension: Extension<Context>): () => void {
    if (this.signal.aborted) throw new Error('Editor session is closed')
    const binding = new AbortController()
    let cleanup: void | (() => void)
    try {
      cleanup = extension(this.context, binding.signal)
    } catch (error) {
      binding.abort()
      throw error
    }
    const remove = () => {
      if (!this.removers.delete(remove)) return
      binding.abort()
      if (cleanup) cleanup()
    }
    this.removers.add(remove)
    // An extension can synchronously close its host during installation.
    if (this.signal.aborted) remove()
    return remove
  }

  dispose(): void {
    if (this.signal.aborted) return
    this.lifetime.abort()
    const errors: unknown[] = []
    for (const remove of Array.from(this.removers).reverse()) {
      try { remove() }
      catch (error) { errors.push(error) }
    }
    if (errors.length) throw errors[0]
  }
}
