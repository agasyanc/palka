import { Watcher } from 'palka/events'

export interface Tool<Context> {
  readonly name: string
  readonly available?: boolean
  activate?(context: Context): void
  cancel?(context: Context): boolean
  deactivate?(context: Context): void
}

type Hold<T> = { prior: T | null | undefined; released: boolean }

/** A session owns one active mode. The first available registration is the default. */
export class Tools<Context, T extends Tool<Context> = Tool<Context>> extends Watcher {
  private entries = new Map<string, { tool: T }>()
  private current: T | null = null
  private last: T | null = null
  private holds: Hold<T>[] = []
  private disposed = false
  private switching = false

  constructor(protected readonly context: Context, tools: readonly T[] = []) {
    super()
    for (const tool of tools) this.register(tool)
    if (tools.length) this.activateDefault()
  }

  get active(): T | null { return this.current }
  get previous(): T | null { return this.last }
  get items(): readonly T[] { return Array.from(this.entries.values(), entry => entry.tool) }
  get(name: string): T | undefined { return this.entries.get(name)?.tool }
  has(name: string): boolean { return this.entries.has(name) }

  register(tool: T): () => void {
    if (this.disposed || this.switching) throw new Error('Cannot register during a transition or after disposal')
    const name = tool.name
    if (!name || this.has(name)) throw new Error('Invalid or duplicate tool name: ' + name)
    const entry = { tool }
    this.entries.set(name, entry)
    this.fire('register', tool)
    return () => { if (this.entries.get(name) === entry) this.unregister(name) }
  }

  unregister(name: string): boolean {
    const tool = this.get(name)
    if (!tool || this.switching || this.disposed) return false
    this.entries.delete(name)
    for (const hold of this.holds) if (hold.prior === tool) hold.prior = undefined
    if (this.last === tool) this.last = null
    if (tool === this.current) {
      this.change(this.popHold())
    }
    this.fire('unregister', tool)
    return true
  }

  private defaultTool(): T | null {
    for (const { tool } of this.entries.values()) if (tool.available !== false) return tool
    return null
  }

  private resolve(value: string | T): T | undefined {
    if (this.switching || this.disposed) return
    const tool = typeof value === 'string' ? this.get(value) : value
    if (!tool || this.get(tool.name) !== tool) return
    if (tool.available !== false) return tool
    this.fire('unavailable', tool)
  }

  activate(value: string | T): boolean {
    const tool = this.resolve(value)
    if (!tool) return false
    this.holds.length = 0
    return this.change(tool)
  }

  /** Ask the current tool to roll back unfinished work without switching modes. */
  cancel(): boolean {
    if (this.switching || this.disposed) return false
    return this.current?.cancel?.(this.context) ?? false
  }

  activateDefault(): boolean {
    const tool = this.defaultTool()
    return tool ? this.activate(tool) : false
  }

  /** Release functions may run out of order. An explicit selection supersedes all holds. */
  temporary(value: string | T): () => void {
    const tool = this.resolve(value)
    if (!tool || tool === this.current) return () => {}
    const hold = { prior: this.current, released: false }
    this.holds.push(hold)
    this.change(tool)
    return () => {
      if (hold.released) return
      hold.released = true
      if (this.holds[this.holds.length - 1] === hold) {
        this.change(this.popHold())
      }
    }
  }

  private popHold(): T | null {
    while (this.holds.length) {
      const { prior } = this.holds.pop()!
      if (this.holds[this.holds.length - 1]?.released) continue
      if (prior === null || (prior && prior.available !== false)) return prior
    }
    return this.defaultTool()
  }

  private change(next: T | null): boolean {
    const previous = this.current
    if (next === previous) return false
    this.switching = true
    try {
      previous?.deactivate?.(this.context)
      this.current = next
      this.last = previous && this.get(previous.name) === previous ? previous : null
      try {
        next?.activate?.(this.context)
      } catch (error) {
        this.current = this.last
        this.last = null
        this.holds.length = 0
        this.current?.activate?.(this.context)
        throw error
      }
    } finally {
      this.switching = false
    }
    this.fire('activate', next, previous)
    return true
  }

  dispose(): void {
    if (this.disposed || this.switching) return
    this.disposed = true
    this.holds.length = 0
    this.entries.clear()
    try {
      this.change(null)
    } finally {
      // A failing deactivate hook must not retain either tool in a closed registry.
      this.current = null
      this.last = null
    }
  }
}

export { ShapeTool, type ShapeInput, type ShapeToolOptions } from './shape_tool.js'
export { MoveTool, type MoveAction, type MovePlan } from './move_tool.js'
