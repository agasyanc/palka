import { Watcher } from 'palka/events'

/** One user intent. Keep model state in the editor and read it on demand. */
export interface Action {
  readonly id: string
  readonly label: string
  enabled?(): boolean
  checked?(): boolean
  run(): void | Promise<void>
}

/** An editor-local collection. Registration order is also iteration order. */
export class Actions extends Watcher implements Iterable<Action> {
  private readonly entries = new Map<string, Action>()

  register(action: Action): () => void {
    const { id } = action
    if (!id.trim()) throw new Error('Expected an action ID')
    if (this.entries.has(id)) throw new Error('Duplicate action: ' + id)
    this.entries.set(id, action)
    this.invalidate()
    let registered = true
    return () => {
      if (!registered) return
      registered = false
      this.entries.delete(id)
      this.invalidate()
    }
  }

  get(id: string): Action | undefined { return this.entries.get(id) }
  [Symbol.iterator](): IterableIterator<Action> { return this.entries.values() }

  enabled(id: string): boolean {
    const action = this.get(id)
    return !!action && (action.enabled?.() ?? true)
  }

  checked(id: string): boolean { return this.get(id)?.checked?.() ?? false }

  /** False means unavailable. Invoke synchronously even for a promise-returning action. */
  run(id: string): boolean | Promise<boolean> {
    const action = this.get(id)
    if (!action || action.enabled?.() === false) return false
    const result = action.run()
    return result && typeof result.then === 'function' ? result.then(() => true) : true
  }

  /** Notify consumers that presentation may have changed without evaluating every action. */
  invalidate(): void { this.fire('change') }
}
