import { Track, type Compose, type Interpolator, type PropertyAddress } from 'palka/animation'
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

export interface KeyframeOptions<T, V, C> {
  address(target: T): PropertyAddress<T, V>
  apply(initial: V, input: C, target: T): V
  canEdit?(target: T): boolean
  /** Default for newly created tracks. Existing tracks keep their own rules. */
  interpolator?: Interpolator<V>
}

type Patch = Map<string, StoredTrack | undefined>

/** One document's key mode. Only committed tracks enter history or export. */
export class KeyframeEditor extends Watcher {
  private readonly index = new Map<string, StoredTrack>()
  private draft?: Map<string, unknown>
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
    this.position = time
    this.fire('time', time)
  }

  track<T, V>(address: PropertyAddress<T, V>): Track<T, V> | undefined {
    const track = this.index.get(address.key)
    if (track) address.checkType(track.address.property)
    return track as Track<T, V> | undefined
  }

  read<T, V>(address: PropertyAddress<T, V>, target: T): V {
    const track = this.track(address)
    if (this.draft?.has(address.key)) return this.draft.get(address.key) as V
    return track ? track.sample(this.time) : address.inherit(this, target)
  }

  compose<T, V>(address: PropertyAddress<T, V>, target: T, assemble: Compose<V>): V {
    if (address.channel !== undefined) throw new Error('Expected a whole property')
    const base = this.read(address, target)
    return assemble(base, channel => {
      const part = channel.address(address)
      return this.draft?.has(part.key) || this.index.has(part.key)
        ? this.read(part, target) : channel.get(base)
    })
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
      edit: items => this.edit(items, options, address, allowed)
    })
  }

  private edit<T, V, C>(items: readonly T[], options: KeyframeOptions<T, V, C>,
    resolve: (target: T) => PropertyAddress<T, V>, allowed: (items: readonly T[]) => boolean): Interaction<C> {
    const time = this.time
    const entries = items.map(target => {
      const address = resolve(target)
      const track = this.track(address)
      const initial = track ? track.sample(time) : address.inherit(this, target)
      return { target, address, initial, track }
    })
    let draft = new Map<string, V>()
    const valid = () => this.time === time && allowed(items) && entries.every(({ address, target, track }) =>
      resolve(target).key === address.key && this.track(address) === track)
    const cancel = () => {
      if (this.draft !== draft) return
      this.draft = undefined
      if (draft.size) this.fire('preview')
    }
    return {
      begin: () => {
        if (this.draft || !valid()) throw new Error('Keyframe edit unavailable')
        this.draft = draft
      },
      update: input => {
        if (this.draft !== draft) return
        if (!allowed(items)) return cancel()
        const next = new Map<string, V>()
        for (const { target, address, initial } of entries) {
          const value = options.apply(initial, input, target)
          const { key, property } = address
          if (next.has(key) && !property.type.equals(next.get(key) as V, value)) throw new Error('Conflicting key values')
          next.set(key, value)
        }
        if (this.draft !== draft) return
        this.draft = draft = next
        this.fire('preview')
      },
      cancel,
      commit: () => {
        if (this.draft !== draft) return
        try {
          if (!valid()) return
          const before: Patch = new Map(), after: Patch = new Map()
          for (const { address, initial, track } of entries) {
            const { key, property } = address
            if (!draft.has(key) || after.has(key)) continue
            const value = draft.get(key) as V
            if (property.type.equals(initial, value)) continue
            before.set(key, track)
            after.set(key, track ? track.withKey(time, value) :
              new Track(address, [{ time, value }], options.interpolator))
          }
          if (after.size) this.record(before, after)
        } finally { cancel() }
      }
    }
  }

  private record(before: Patch, after: Patch): void {
    const replace = (patch: Patch) => {
      this.draft = undefined
      for (const [key, track] of patch) {
        if (track) this.index.set(key, track)
        else this.index.delete(key)
      }
      this.fire('change')
    }
    this.history.execute({ execute: () => replace(after), undo: () => replace(before) })
  }
}
