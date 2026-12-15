import { Watcher } from 'palka/events'

/** One base value per surface, with independently releasable overrides. */
export class Cursor extends Watcher {
  private overrides = new Set<{ name: string; priority: number }>()
  private value: string

  constructor(private base = 'default') {
    super()
    this.value = base
  }

  get current() { return this.value }

  set(name: string): void {
    if (name === this.base) return
    this.base = name
    if (!this.overrides.size) this.update()
  }

  temporary(name: string, { priority = 0 } = {}): () => void {
    if (!Number.isFinite(priority)) throw new RangeError('Expected a finite cursor priority')
    const entry = { name, priority }
    this.overrides.add(entry)
    this.update()
    return () => { if (this.overrides.delete(entry)) this.update() }
  }

  /** Drop temporary values, keeping the latest base. */
  clear(): void {
    this.overrides.clear()
    this.update()
  }

  private update() {
    let next = this.base, priority = -Infinity
    for (const entry of this.overrides) {
      if (entry.priority >= priority) {
        next = entry.name
        priority = entry.priority
      }
    }
    if (next === this.value) return
    this.value = next
    this.fire('change', next)
  }
}

export interface CursorImage {
  url: string
  /** Image pixels per logical pixel. */
  density?: number
  variants?: readonly { url: string; density: number }[]
  hotspot?: { x: number; y: number }
  fallback?: string
}

type Source = CursorImage | string | (() => CursorImage | string)

/** Resolve only registered names. A string denotes a native cursor. */
export class CursorTheme extends Watcher {
  private entries = new Map<string, { source: Source; cached?: CursorImage | string }>()

  register(name: string, source: Source): () => void {
    const entry = { source }
    this.entries.set(name, entry)
    this.fire('change', name)
    return () => {
      if (this.entries.get(name) !== entry) return
      this.entries.delete(name)
      this.fire('change', name)
    }
  }

  resolve(name: string): CursorImage | string {
    const entry = this.entries.get(name)
    if (!entry) return name
    return entry.cached ??= typeof entry.source === 'function' ? entry.source() : entry.source
  }

  invalidate(): void {
    for (const entry of this.entries.values()) entry.cached = undefined
    this.fire('change')
  }
}
