import { mixNumber } from './mix.js'
import type { Interaction } from './interaction.js'

function key(id: string): string {
  if (!id.trim()) throw new Error('Expected a non-empty id')
  return id
}

export interface ValueTypeOptions<V> {
  readonly equals?: (a: V, b: V) => boolean
  readonly mix?: (from: V, to: V, progress: number) => V
}

/** Share one type across properties with the same value semantics. */
export class ValueType<V> {
  readonly id: string
  readonly equals: (a: V, b: V) => boolean
  readonly mix?: (from: V, to: V, progress: number) => V

  constructor(id: string, options: ValueTypeOptions<V> | ((a: V, b: V) => boolean) = {}) {
    this.id = key(id)
    this.equals = typeof options === 'function' ? options : options.equals ?? Object.is
    if (typeof options !== 'function') this.mix = options.mix
  }

  // Keep mix directly callable on the standard number type.
  static readonly number = Object.freeze(Object.assign(new ValueType<number>('number'), { mix: mixNumber }))
  static readonly boolean = Object.freeze(new ValueType<boolean>('boolean'))
  static readonly string = Object.freeze(new ValueType<string>('string'))
}

export interface PropertyOptions<T, V> {
  /** Pure output rule. The getter and stored values stay untouched. */
  readonly normalize?: (value: V, target: T) => V
}

/** A read-only description. The application owns mutations and history. */
export class Property<T, V> {
  readonly id: string
  readonly normalize?: (value: V, target: T) => V

  constructor(id: string, readonly type: ValueType<V>, readonly get: (target: T) => V,
    options?: PropertyOptions<T, V>) {
    this.id = key(id)
    this.normalize = options?.normalize
  }
}

// A runtime id cannot tell TypeScript which value type was registered.
interface Entry<T> {
  readonly id: string
  readonly type: { readonly id: string }
  readonly get: (target: T) => unknown
}

/** Ordered schema shared by all targets. Extend a schema by copying its entries. */
export class Properties<T> implements Iterable<Entry<T>> {
  private readonly entries = new Map<string, Entry<T>>()

  constructor(source?: Properties<T>) {
    if (source) for (const entry of source) this.add(entry)
  }

  private add(entry: Entry<T>): void {
    if (this.entries.has(entry.id)) throw new Error('Duplicate property: ' + entry.id)
    this.entries.set(entry.id, entry)
  }

  define<V>(id: string, type: ValueType<V>, get: (target: T) => V, options?: PropertyOptions<T, V>): Property<T, V> {
    const property = new Property(id, type, get, options)
    this.add(property)
    return property
  }

  get(id: string): Entry<T> | undefined { return this.entries.get(id) }

  [Symbol.iterator](): IterableIterator<Entry<T>> { return this.entries.values() }
}

export type Reading<V> =
  | { state: 'empty' }
  | { state: 'mixed' }
  | { state: 'uniform', value: V }

export interface PropertyEditing<T, C> {
  canEdit?(targets: readonly T[]): boolean
  edit(targets: readonly T[]): Interaction<C>
}

/** Read the live selection. Each edit owns a separate snapshot of its membership. */
export class PropertyBinding<T, V, C = V> {
  constructor(
    readonly property: Property<T, V>,
    private readonly targets: () => readonly T[],
    private readonly editing?: PropertyEditing<T, C>
  ) {}

  read(): Reading<V> {
    const targets = this.targets()
    if (!targets.length) return { state: 'empty' }
    const { get, type } = this.property
    const value = get(targets[0])
    for (let i = 1; i < targets.length; i++) {
      if (!type.equals(value, get(targets[i]))) return { state: 'mixed' }
    }
    return { state: 'uniform', value }
  }

  private allowed(targets: readonly T[]): boolean {
    return !!this.editing && targets.length > 0 && (this.editing.canEdit?.(targets) ?? true)
  }

  editable(): boolean { return this.allowed(this.targets()) }

  createEdit(): Interaction<C> | null {
    if (!this.editing) return null
    const targets = this.targets()
    if (!this.allowed(targets)) return null
    return this.editing.edit([...new Set(targets)])
  }
}
