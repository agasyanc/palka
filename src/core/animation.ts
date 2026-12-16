import type { Property } from './properties.js'

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('Expected finite time')
  return value
}

/** Identity within a document. The application resolves owners and nested IDs. */
export class PropertyAddress<T, V> {
  readonly path: readonly string[]
  readonly channel?: string
  readonly key: string

  constructor(readonly owner: string, readonly property: Property<T, V>,
    options: { path?: readonly string[], channel?: string } = {}) {
    this.path = Object.freeze([...(options.path ?? [])])
    this.channel = options.channel
    const parts = [owner, ...this.path, property.id]
    if (this.channel !== undefined) parts.push(this.channel)
    if (parts.some(id => typeof id !== 'string' || !id.trim())) throw new Error('Empty address component')
    this.key = JSON.stringify([owner, this.path, property.id, this.channel])
    Object.freeze(this)
  }
}

/** A pure rule for mixing values. Progress is relative to the current interval. */
export class Interpolator<V> {
  constructor(readonly mix: (from: V, to: V, progress: number) => V) { Object.freeze(this) }

  static step<V>(): Interpolator<V> { return new Interpolator<V>(from => from) }
  static readonly linear = new Interpolator<number>((a, b, t) => a * (1 - t) + b * t)
}

export interface Keyframe<V> {
  readonly time: number
  readonly value: V
  /** Optional override for the interval starting here. */
  readonly interpolator?: Interpolator<V>
}

/** Immutable key list. Treat application-defined values as immutable too. */
export class Track<T, V> {
  readonly keys: readonly Keyframe<V>[]

  constructor(readonly address: PropertyAddress<T, V>, keys: readonly Keyframe<V>[],
    readonly interpolator: Interpolator<V> = Interpolator.step<V>()) {
    if (!keys.length) throw new Error('A track needs at least one key')
    const sorted = keys.map(({ time, value, interpolator }) =>
      Object.freeze({ time: finite(time), value, interpolator })).sort((a, b) => a.time - b.time)
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].time === sorted[i - 1].time) throw new Error('Duplicate key time')
    }
    this.keys = Object.freeze(sorted)
    Object.freeze(this)
  }

  /** Replace the value at an exact time or split the surrounding interval. */
  withKey(time: number, value: V): Track<T, V> {
    finite(time)
    const keys = this.keys.slice()
    const index = keys.findIndex(key => key.time >= time)
    if (index < 0) keys.push({ time, value })
    else if (keys[index].time === time) {
      if (this.address.property.type.equals(keys[index].value, value)) return this
      keys[index] = { ...keys[index], value }
    } else {
      keys.splice(index, 0, { time, value, interpolator: keys[index - 1]?.interpolator })
    }
    return new Track(this.address, keys, this.interpolator)
  }

  sample(time: number): V {
    finite(time)
    const keys = this.keys
    let low = 0, high = keys.length - 1
    if (time <= keys[low].time) return keys[low].value
    if (time >= keys[high].time) return keys[high].value
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2)
      if (keys[mid].time <= time) low = mid
      else high = mid
    }
    const a = keys[low], b = keys[high]
    if (time === a.time) return a.value
    const span = b.time - a.time
    const t = Number.isFinite(span) ? (time - a.time) / span
      : (time / 2 - a.time / 2) / (b.time / 2 - a.time / 2)
    return (a.interpolator ?? this.interpolator).mix(a.value, b.value, t)
  }
}

// Erase the value type only at the heterogeneous index boundary.
interface Source {
  readonly address: { readonly key: string, readonly property: { readonly type: object } }
  sample(time: number): unknown
}

/** One read-only time projection. at() shares the track index, never the frame cache. */
export class EvaluationContext {
  private readonly sources: ReadonlyMap<string, Source>
  private readonly values = new Map<string, unknown>()
  private readonly pending = new Set<string>()

  constructor(readonly time: number, tracks: Iterable<Source> | EvaluationContext = []) {
    finite(time)
    if (tracks instanceof EvaluationContext) {
      this.sources = tracks.sources
    } else {
      const index = new Map<string, Source>()
      for (const track of tracks) {
        const key = track.address.key
        if (index.has(key)) throw new Error('Duplicate track: ' + key)
        index.set(key, track)
      }
      this.sources = index
    }
    Object.freeze(this)
  }

  at(time: number): EvaluationContext {
    return new EvaluationContext(time, this)
  }

  read<T, V>(address: PropertyAddress<T, V>, target: T): V {
    const { key, property } = address
    const source = this.sources.get(key)
    if (!source) return property.get(target)
    if (source.address.property.type !== property.type) throw new Error('Property type mismatch: ' + key)
    if (this.values.has(key)) return this.values.get(key) as V
    if (this.pending.has(key)) throw new Error('Circular evaluation: ' + key)
    this.pending.add(key)
    try {
      const value = source.sample(this.time)
      this.values.set(key, value)
      return value as V
    } finally {
      this.pending.delete(key)
    }
  }
}
