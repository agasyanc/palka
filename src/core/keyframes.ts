import { EvaluationContext, SourceIndex, Track, type FrameArguments, type Compose, type Interpolator, type PropertyAddress } from 'palka/animation'
import { Property, PropertyBinding } from 'palka/properties'
import { Watcher } from 'palka/events'
import type { History } from './history.js'
import type { Interaction } from './interaction.js'

// The address type is checked before recovering the typed track.
interface StoredTrack {
  readonly address: { readonly key: string, readonly property: { readonly type: object } }
  readonly keys: readonly { readonly time: number, readonly value: unknown }[]
  sample(time: number): unknown
}

export interface KeyframeRules<T, V> {
  canEdit?(target: T): boolean
  /** Default for newly created tracks. Existing tracks keep their own rules. */
  interpolator?: Interpolator<V>
}

export interface KeyframeOptions<T, V, C> extends KeyframeRules<T, V> {
  address(target: T): PropertyAddress<T, V>
  apply(initial: V, input: C, target: T): V
}

/** Each entry infers its own target and value type, sharing only the gesture input. */
export type AddKeyframe<C> = <T, V>(
  address: PropertyAddress<T, V>, target: T,
  apply: (initial: V, input: C, target: T) => V, rules?: KeyframeRules<T, V>
) => void

type Patch = Map<string, StoredTrack | undefined>
type Draft = Map<string, unknown>

interface Preview {
  readonly address: StoredTrack['address']
  sample(time: number): unknown
  track(): StoredTrack
}

interface EntryDescriptor {
  readonly key: string
  readonly property: { readonly type: object }
}

interface Entry<C> extends EntryDescriptor {
  check(other: EntryDescriptor): void
  allowed(): boolean
  valid(): boolean
  update(input: C, next: Draft): void
  unchanged(value: unknown): boolean
  preview(value: unknown): Preview
}

/** One document's key mode. Only committed tracks enter history or export. */
export class KeyframeEditor extends Watcher {
  private readonly index = new Map<string, StoredTrack>()
  private committed?: SourceIndex
  private current?: EvaluationContext
  private draft?: { changes: Map<string, Preview>, sources?: SourceIndex }
  private position = 0

  constructor(private readonly history: Pick<History, 'execute'>, tracks: Iterable<StoredTrack> = []) {
    super()
    for (const track of tracks) {
      if (!(track instanceof Track)) throw new TypeError('Expected a Track')
      const key = track.address.key
      if (this.index.has(key)) throw new Error('Duplicate track: ' + key)
      this.index.set(key, track)
    }
  }

  get time(): number { return this.position }
  get tracks(): IterableIterator<StoredTrack> { return this.index.values() }

  seek(time: number): void {
    if (!Number.isFinite(time)) throw new RangeError('Expected finite time')
    if (time === this.position) return
    this.draft = undefined
    this.current = undefined
    this.position = time
    this.fire('time', time)
  }

  track<T, V>(address: PropertyAddress<T, V>): Track<T, V> | undefined {
    const track = this.index.get(address.key)
    if (track) address.checkType(track.address.property)
    return track as Track<T, V> | undefined
  }

  /** Materialize the visible track for overlays. track() remains committed. */
  previewTrack<T, V>(address: PropertyAddress<T, V>): Track<T, V> | undefined {
    const preview = this.draft?.changes.get(address.key)
    if (!preview) return this.track(address)
    address.checkType(preview.address.property)
    return preview.track() as Track<T, V>
  }

  /** Each update derives an immutable replacement from the gesture's original track. */
  editTrack<T, V, C>(address: PropertyAddress<T, V>,
    apply: (initial: Track<T, V>, input: C) => Track<T, V>): Interaction<C> | null {
    if (this.draft) return null
    const initial = this.track(address)
    if (!initial) return null
    const time = this.time
    const { key, property } = address
    return this.gesture<C>([{
      key, property,
      check: other => address.checkType(other.property),
      allowed: () => true,
      valid: () => this.time === time && this.track(address) === initial,
      update(input, next) {
        const result = apply(initial, input)
        if (!(result instanceof Track) || result.address.key !== key) throw new Error('Expected the same track address')
        address.checkType(result.address.property)
        next.set(key, result)
      },
      unchanged: value => value === initial,
      preview(value) {
        const track = value as Track<T, V>
        return { address, sample: at => track.sample(at), track: () => track }
      }
    }])
  }

  /** Insert on an existing track at the playhead. Never create an override on an inherited channel. */
  insertKey<T, V>(address: PropertyAddress<T, V>): boolean {
    return this.updateTrack(address, track => track.insertKey(this.time))
  }

  /** Commit one outgoing interval edit independently of the playhead. */
  setInterpolator<T, V>(address: PropertyAddress<T, V>, time: number, interpolator: Interpolator<V>): boolean {
    return this.updateTrack(address, track => track.withInterpolator(time, interpolator))
  }

  private updateTrack<T, V>(address: PropertyAddress<T, V>, update: (track: Track<T, V>) => Track<T, V>): boolean {
    if (this.draft) return false
    const track = this.track(address)
    if (!track) return false
    const next = update(track)
    if (next === track) return false
    this.record(new Map([[address.key, track]]), new Map([[address.key, next]]))
    return true
  }

  /** Capture the current gesture. Expressions belong to the view, never to the keys. */
  frame<E = undefined>(...options: FrameArguments<E>): EvaluationContext<E> {
    const committed = this.committed ??= new SourceIndex(this.tracks)
    const draft = this.draft
    const sources = draft?.changes.size
      ? draft.sources ??= new SourceIndex(draft.changes.values(), committed)
      : committed
    return new EvaluationContext<E>(this.time, sources, ...options)
  }

  private get raw(): EvaluationContext {
    return this.current ??= this.frame()
  }

  read<T, V>(address: PropertyAddress<T, V>, target: T): V {
    return this.raw.base(address, target)
  }

  compose<T, V>(address: PropertyAddress<T, V>, target: T, assemble: Compose<V>): V {
    return this.raw.compose(address, target, assemble)
  }

  bind<T, V, C = V>(property: Property<T, V>, targets: () => readonly T[], options: KeyframeOptions<T, V, C>): PropertyBinding<T, V, C> {
    const address = (target: T) => {
      const at = options.address(target)
      if (at.property.id !== property.id || at.property.type !== property.type) throw new Error('Incompatible key address')
      return at
    }
    const view = new Property(property.id, property.type, (target: T) => this.read(address(target), target))
    const allowed = (items: readonly T[]) => items.every(item => options.canEdit?.(item) ?? true)
    return new PropertyBinding(view, targets, {
      canEdit: allowed,
      edit: items => this.gesture(items.map(target => {
        const at = address(target)
        return this.entry<C, T, V>(at, target, (start, input) => options.apply(start, input, target),
          options, () => address(target).key === at.key)
      }))
    })
  }

  /** Declare all writes synchronously. An empty or locked plan cannot start. */
  edit<C>(plan: (add: AddKeyframe<C>) => void): Interaction<C> | null {
    if (this.draft) return null
    const entries: Entry<C>[] = []
    let open = true, blocked = false
    try {
      plan((address, target, apply, rules) => {
        if (!open) throw new Error('Keyframe plan already closed')
        if (rules?.canEdit && !rules.canEdit(target)) blocked = true
        if (!blocked) entries.push(this.entry(address, target, apply, rules))
      })
    } finally { open = false }
    if (blocked || !entries.length) return null
    return this.gesture(entries)
  }

  // Keep the address, initial value and update function typed together. Only
  // the heterogeneous draft erases V, after checking aliases for compatibility.
  private entry<C, T, V>(address: PropertyAddress<T, V>, target: T,
    apply: (initial: V, input: C, target: T) => V, rules?: KeyframeRules<T, V>,
    sameAddress?: () => boolean): Entry<C> {
    const { key, property } = address
    const track = this.track(address)
    const time = this.time
    const initial = this.raw.base(address, target)
    const interpolator = rules?.interpolator
    return {
      key, property,
      check: other => address.checkType(other.property),
      allowed: () => rules?.canEdit?.(target) ?? true,
      valid: () => this.time === time && this.track(address) === track && (sameAddress?.() ?? true),
      update(input, next) {
        const value = apply(initial, input, target)
        if (next.has(key) && !property.type.equals(next.get(key) as V, value)) {
          throw new Error('Conflicting key values')
        }
        next.set(key, value)
      },
      unchanged: value => property.type.equals(initial, value as V),
      preview(sample) {
        const value = sample as V
        // At the edit time the key is exact. Materialize a track only for
        // a different time (e.g. a delayed dependency) or on commit.
        let result: StoredTrack | undefined
        const materialize = () => result ??= track ? track.withKey(time, value) :
          new Track(address, [{ time, value }], interpolator)
        return {
          address,
          sample: at => at === time ? value : materialize().sample(at),
          track: materialize
        }
      }
    }
  }

  private gesture<C>(entries: Entry<C>[]): Interaction<C> {
    const unique = new Map<string, Entry<C>>()
    for (const entry of entries) {
      const first = unique.get(entry.key)
      if (first) first.check(entry)
      else unique.set(entry.key, entry)
    }
    const draft: NonNullable<typeof this.draft> = { changes: new Map() }
    const valid = () => entries.every(entry => entry.allowed() && entry.valid())
    const cancel = () => {
      if (this.draft !== draft) return
      this.draft = undefined
      this.current = undefined
      if (draft.changes.size) this.fire('preview')
    }
    return {
      begin: () => {
        if (this.draft || !valid()) throw new Error('Keyframe edit unavailable')
        this.draft = draft
      },
      update: input => {
        if (this.draft !== draft) return
        if (!entries.every(entry => entry.allowed())) return cancel()
        const next: Draft = new Map()
        for (const entry of entries) entry.update(input, next)
        if (this.draft !== draft) return
        // An unchanged untracked channel must inherit the parent's new value,
        // exactly as it will after commit. Compare only after checking aliases.
        const changes = new Map<string, Preview>()
        for (const [key, value] of next) {
          const entry = unique.get(key)!
          if (!entry.unchanged(value)) changes.set(key, entry.preview(value))
        }
        draft.changes = changes
        draft.sources = undefined
        this.current = undefined
        this.fire('preview')
      },
      cancel,
      commit: () => {
        if (this.draft !== draft) return
        try {
          if (!valid()) return
          const before: Patch = new Map(), after: Patch = new Map()
          for (const [key, preview] of draft.changes) {
            before.set(key, this.index.get(key))
            after.set(key, preview.track())
          }
          if (after.size) this.record(before, after)
        } finally { cancel() }
      }
    }
  }

  private record(before: Patch, after: Patch): void {
    const replace = (patch: Patch) => {
      this.draft = undefined
      this.current = undefined
      this.committed = undefined
      for (const [key, track] of patch) {
        if (track) this.index.set(key, track)
        else this.index.delete(key)
      }
      this.fire('change')
    }
    this.history.execute({ execute: () => replace(after), undo: () => replace(before) })
  }
}
