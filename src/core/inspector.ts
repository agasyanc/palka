import { FrameScheduler, type FrameSource } from './frame.js'

export interface InspectorSection<C> {
  matches(context: C): boolean
  /** A refresh can change the target while the section stays active. */
  bind?(context: C, previous?: C): void
  update(context: C): void
  unbind?(previous: C): void
}

export interface InspectorOptions<C> {
  /** Lower values come first. Ties keep registration order. */
  rank?(id: string, context: C): number
  onChange?(ids: readonly string[]): void
  /** Use null for manual scheduling with flush(). */
  frames?: FrameSource | null
}

type Entry<C> = { id: string, section: InspectorSection<C> }

/** Coordinate independent property sections without owning their widgets or data. */
export class Inspector<C> {
  private readonly entries = new Map<string, Entry<C>>()
  private active = new Map<string, Entry<C>>()
  private ids: readonly string[] = Object.freeze([])
  private previous?: C
  private readonly scheduler?: FrameScheduler
  private pending = false
  private rebuild = false
  private suspended = false
  private destroyed = false
  private running = false

  constructor(private readonly context: () => C, private readonly options: InspectorOptions<C> = {}) {
    if (options.frames !== null) this.scheduler = new FrameScheduler(() => this.flush(), options.frames)
  }

  get activeIds(): readonly string[] { return this.ids }

  register(id: string, section: InspectorSection<C>): () => void {
    if (this.destroyed) throw new Error('Inspector is destroyed')
    if (this.entries.has(id)) throw new Error('Duplicate inspector section: ' + id)
    const entry = { id, section }
    this.entries.set(id, entry)
    this.refresh()
    return () => {
      if (this.entries.get(id) !== entry) return
      this.entries.delete(id)
      this.refresh()
    }
  }

  refresh(): void {
    if (this.destroyed || this.suspended) return
    this.rebuild = true
    this.update()
  }

  update(): void {
    if (this.destroyed || this.suspended) return
    this.pending = true
    this.scheduler?.request()
  }

  /** Consume only the current request. Changes during a pass belong to the next one. */
  flush(): void {
    if (!this.pending || this.running) return
    this.scheduler?.cancel()
    const rebuild = this.rebuild
    this.pending = this.rebuild = false
    this.running = true
    try {
      const context = this.context()
      if (this.suspended || this.destroyed) return
      const previous = this.previous
      const old = this.active
      if (rebuild) {
        const next = Array.from(this.entries.values()).filter(e => e.section.matches(context))
        const rank = this.options.rank
        if (rank) next.sort((a, b) => rank(a.id, context) - rank(b.id, context))
        this.active = new Map(next.map(e => [e.id, e]))
        for (const [id, entry] of old) {
          if (this.active.get(id) !== entry) entry.section.unbind?.(previous!)
        }
      }
      if (this.suspended || this.destroyed) return
      this.previous = context
      for (const [id, entry] of this.active) {
        if (this.suspended || this.destroyed) return
        if (rebuild) entry.section.bind?.(context, old.get(id) === entry ? previous : undefined)
        if (!this.suspended && !this.destroyed) entry.section.update(context)
      }
      if (rebuild) this.publish()
    } finally {
      this.running = false
    }
  }

  private publish(): void {
    const ids = Array.from(this.active.keys())
    if (ids.length === this.ids.length && ids.every((id, i) => this.ids[i] === id)) return
    this.ids = Object.freeze(ids)
    this.options.onChange?.(this.ids)
  }

  suspend(): void {
    if (this.suspended || this.destroyed) return
    this.suspended = true
    this.release()
  }

  private release(): void {
    this.scheduler?.cancel()
    this.pending = this.rebuild = false
    const old = this.active
    this.active = new Map()
    const previous = this.previous
    this.previous = undefined
    for (const { section } of old.values()) section.unbind?.(previous!)
    this.publish()
  }

  resume(): void {
    if (!this.suspended || this.destroyed) return
    this.suspended = false
    this.refresh()
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.release()
    this.scheduler?.destroy()
    this.entries.clear()
  }
}
