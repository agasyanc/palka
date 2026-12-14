/** One derived value per source and cache. Use for resources managed by the GC. */
export class RenderCache<K extends object, V> {
  private entries = new WeakMap<K, { version: number, value: V }>()

  constructor(
    private readonly versionOf: (source: K) => number,
    private readonly build: (source: K) => V
  ) {}

  get(source: K): V {
    const version = this.versionOf(source)
    const entry = this.entries.get(source)
    if (entry && entry.version === version) return entry.value
    const value = this.build(source)
    this.entries.set(source, { version, value })
    return value
  }

  delete(source: K): boolean { return this.entries.delete(source) }
  clear(): void { this.entries = new WeakMap() }
}
