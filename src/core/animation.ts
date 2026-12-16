import { intervalIndex, fraction, interval } from './interval.js'
import { Curve } from './curve.js'
import { isLinear, linearDerivative, mixNumber } from './mix.js'
import type { Property, ValueType } from './properties.js'

export { Curve }

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('Expected finite time')
  return value
}

export type Compose<V> = (base: V, read: <C>(channel: PropertyChannel<V, C>) => C) => V

interface Reader {
  read<T, V>(address: PropertyAddress<T, V>, target: T): V
}

/** One reusable projection of a compound value. No reference to a frame. */
export class PropertyChannel<V, C> {
  private readonly addresses = new WeakMap<object, unknown>()

  readonly normalize?: (value: C) => C

  constructor(readonly id: string, readonly type: ValueType<C>, readonly get: (value: V) => C,
    options?: { normalize?: (value: C) => C }) {
    this.normalize = options?.normalize
    if (typeof id !== 'string' || !id.trim()) throw new Error('Empty channel id')
    Object.freeze(this)
  }

  address<T>(parent: PropertyAddress<T, V>): PropertyAddress<T, C> {
    if (parent.channel !== undefined) throw new Error('Expected a whole property')
    let address = this.addresses.get(parent) as PropertyAddress<T, C> | undefined
    if (!address) {
      address = new PropertyAddress(parent.owner, new ChannelProperty(parent, this),
        { path: parent.path, channel: this.id })
      this.addresses.set(parent, address)
    }
    return address
  }
}

// A plain property read uses the model. A missing channel track inherits the
// raw parent at the reader's time, never its already composed output.
class ChannelProperty<T, V, C> implements Property<T, C> {
  readonly id: string
  readonly type: ValueType<C>
  readonly get: (target: T) => C
  readonly normalize?: (value: C) => C

  constructor(readonly parent: PropertyAddress<T, V>, readonly part: PropertyChannel<V, C>) {
    this.id = parent.property.id
    this.type = part.type
    this.normalize = part.normalize
    this.get = target => part.get(parent.property.get(target))
    Object.freeze(this)
  }

  inherit(reader: Reader, target: T): C {
    return this.part.get(reader.read(this.parent, target))
  }
}

/** Identity within a document. The application resolves owners and nested IDs. */
export class PropertyAddress<T, V> {
  readonly path: readonly string[]
  readonly channel?: string
  readonly key: string
  readonly wholeKey: string

  constructor(readonly owner: string, readonly property: Property<T, V>,
    options: { path?: readonly string[], channel?: string } = {}) {
    this.path = Object.freeze([...(options.path ?? [])])
    this.channel = options.channel
    const parts = [owner, ...this.path, property.id]
    if (this.channel !== undefined) parts.push(this.channel)
    if (parts.some(id => typeof id !== 'string' || !id.trim())) throw new Error('Empty address component')
    this.key = JSON.stringify([owner, this.path, property.id, this.channel])
    this.wholeKey = this.channel === undefined ? this.key : JSON.stringify([owner, this.path, property.id, null])
    Object.freeze(this)
  }

  /** A channel value and the whole value it belongs to must both be compatible. */
  checkType(other: { readonly type: object }): void {
    if (this.property.type !== other.type) throw new Error('Property type mismatch: ' + this.key)
    if (this.property instanceof ChannelProperty && other instanceof ChannelProperty &&
        this.property.parent.property.type !== other.parent.property.type) {
      throw new Error('Parent type mismatch: ' + this.key)
    }
  }

  /** Fallback when this address has neither a sample nor a preview. */
  inherit(reader: Reader, target: T): V {
    return this.property instanceof ChannelProperty
      ? this.property.inherit(reader, target) : this.property.get(target)
  }
}

function hold<V>(from: V): V { return from }

export interface InterpolatorOptions<V> {
  readonly mix: (from: V, to: V, progress: number) => V
  /** Rebase both halves around mix(from, to, progress), or decline with null. */
  readonly split?: (from: V, to: V, progress: number) => readonly [Interpolator<V>, Interpolator<V>] | null
  /** Change per unit of progress. Return null where the derivative is undefined. */
  readonly derivative?: (from: V, to: V, progress: number) => V | null
}

/** A pure rule for mixing values. Progress is relative to the current interval. */
export class Interpolator<V> implements InterpolatorOptions<V> {
  readonly mix: InterpolatorOptions<V>['mix']
  readonly split?: InterpolatorOptions<V>['split']
  readonly derivative?: InterpolatorOptions<V>['derivative']

  constructor(options: InterpolatorOptions<V>)
  constructor(mix: InterpolatorOptions<V>['mix'], split?: InterpolatorOptions<V>['split'])
  constructor(rule: InterpolatorOptions<V> | InterpolatorOptions<V>['mix'], split?: InterpolatorOptions<V>['split']) {
    this.mix = typeof rule === 'function' ? rule : rule.mix
    this.split = typeof rule === 'function' ? split : rule.split
    this.derivative = (typeof rule === 'function' ? undefined : rule.derivative) ?? linearDerivative(this.mix)
    Object.freeze(this)
  }

  static isStep<V>(rule: Interpolator<V>): boolean { return rule.mix === hold }
  static step<V>(): Interpolator<V> { return new Interpolator<V>(hold) }
  static readonly linear = new Interpolator<number>(mixNumber)
}

export interface Keyframe<V> {
  readonly time: number
  readonly value: V
  /** Optional override for the interval starting here. */
  readonly interpolator?: Interpolator<V>
  /** Time mapping for this outgoing interval. Hold ignores it. */
  readonly curve?: Curve | ((time: number) => number)
  /** Original time and value endpoints for a restricted interval. Preserve when saving keys. */
  readonly domain?: KeyframeDomain<V>
}

// A nonlinear mixer or a zero-span excursion cannot generally be re-based
// on new endpoints. Both halves sample the same immutable original domain.
export interface KeyframeDomain<V> {
  readonly start: number
  readonly end: number
  readonly from: V
  readonly to: V
}

interface ResolvedKeyframe<V> extends Keyframe<V> {
  readonly curve?: Curve
}

/** Immutable key list. Treat application-defined values as immutable too. */
export class Track<T, V> implements Source<T, V> {
  readonly keys: readonly ResolvedKeyframe<V>[]

  constructor(readonly address: PropertyAddress<T, V>, keys: readonly Keyframe<V>[],
    readonly interpolator: Interpolator<V> = address.property.type.mix
      ? new Interpolator(address.property.type.mix) : Interpolator.step<V>()) {
    if (!keys.length) throw new Error('A track needs at least one key')
    const sorted = keys.map((input): ResolvedKeyframe<V> => {
      const { time, value, interpolator, curve } = input
      const key = { time: finite(time), value, interpolator,
        ...(input.domain && { domain: Object.freeze({ ...input.domain }) }) }
      if (curve === undefined) return Object.freeze(key)
      return Object.freeze({ ...key, curve: typeof curve === 'function' ? new Curve(curve) : curve })
    }).sort((a, b) => a.time - b.time)
    for (let i = 0; i < sorted.length; i++) {
      const { time, domain } = sorted[i]
      const next = sorted[i + 1]
      if (next && time === next.time) throw new Error('Duplicate key time')
      if (domain && (!next || finite(domain.start) > time || finite(domain.end) < next.time)) {
        throw new RangeError('Keyframe domain must cover the outgoing interval')
      }
    }
    this.keys = Object.freeze(sorted)
    Object.freeze(this)
  }

  /** Add a sampled key without retiming the motion. Existing keys are a no-op. */
  insertKey(time: number): Track<T, V> {
    finite(time)
    const index = this.keys.findIndex(key => key.time >= time)
    if (this.keys[index]?.time === time) return this
    const keys = this.keys.slice()
    const value = this.sample(time)
    if (index === 0) {
      keys.unshift({ time, value, interpolator: Interpolator.step<V>() })
    } else if (index < 0) {
      const last = keys.length - 1
      keys[last] = { ...keys[last], interpolator: Interpolator.step<V>(), curve: undefined }
      keys.push({ ...this.keys[last], time, value })
    } else {
      const a = keys[index - 1], b = keys[index]
      const rule = a.interpolator ?? this.interpolator
      const next = { ...a, time, value }
      if (!Interpolator.isStep(rule)) {
        const t = fraction(time, a.time, b.time)
        const curves = !a.domain && t > 0 && t < 1 ? a.curve?.split(t) : null
        const local = curves !== null
        // A spatial half cannot follow progress back across the join.
        const controls = a.curve?.controls
        const bounded = !controls || (controls[1] >= 0 && controls[1] <= 1 &&
          controls[3] >= 0 && controls[3] <= 1)
        const halves = local && bounded && rule.split?.(a.value, b.value, a.curve?.evaluate(t) ?? t)
        if (halves || (local && isLinear(rule.mix))) {
          keys[index - 1] = { ...a, curve: curves?.[0], interpolator: halves ? halves[0] : a.interpolator }
          next.curve = curves?.[1]
          if (halves) next.interpolator = halves[1]
        } else {
          const domain = a.domain ?? { start: a.time, end: b.time, from: a.value, to: b.value }
          keys[index - 1] = { ...a, domain }
          next.domain = domain
        }
      }
      keys.splice(index, 0, next)
    }
    return new Track(this.address, keys, this.interpolator)
  }

  /** Replace only the interval starting at this exact key, retaining its timing curve. */
  withInterpolator(time: number, interpolator: Interpolator<V>): Track<T, V> {
    finite(time)
    const index = this.keys.findIndex(key => key.time === time)
    if (index < 0 || index === this.keys.length - 1) return this
    const key = this.keys[index]
    if ((key.interpolator ?? this.interpolator) === interpolator) return this
    const keys = this.keys.slice()
    keys[index] = { ...key, interpolator, domain: undefined }
    return new Track(this.address, keys, this.interpolator)
  }

  /** Replace the value at an exact time or split the surrounding interval. */
  withKey(time: number, value: V): Track<T, V> {
    finite(time)
    const keys = this.keys.slice()
    const index = keys.findIndex(key => key.time >= time)
    if (index < 0) keys.push({ time, value })
    else if (keys[index].time === time) {
      if (this.address.property.type.equals(keys[index].value, value)) return this
      keys[index] = { ...keys[index], value, domain: undefined }
      if (keys[index - 1]?.domain) keys[index - 1] = { ...keys[index - 1], domain: undefined }
    } else {
      const left = keys[index - 1]
      if (left?.domain) keys[index - 1] = { ...left, domain: undefined }
      keys.splice(index, 0, { time, value, interpolator: left?.interpolator, curve: left?.curve })
    }
    return new Track(this.address, keys, this.interpolator)
  }

  /** Visible key times bound sampling. A split can retain a wider interpolation domain. */
  [interval](index: number) {
    const a = this.keys[index], b = this.keys[index + 1], domain = a.domain
    const rule = a.interpolator ?? this.interpolator
    return {
      rule, hold: Interpolator.isStep(rule), curve: a.curve,
      start: domain ? domain.start : a.time,
      end: domain ? domain.end : b.time,
      from: domain ? domain.from : a.value,
      to: domain ? domain.to : b.value
    }
  }

  sample(time: number): V {
    finite(time)
    const keys = this.keys
    if (time <= keys[0].time) return keys[0].value
    if (time >= keys[keys.length - 1].time) return keys[keys.length - 1].value
    const index = intervalIndex(keys, time)
    if (time === keys[index].time) return keys[index].value
    const { rule, hold, from, to, start, end, curve } = this[interval](index)
    if (hold) return keys[index].value
    const t = fraction(time, start, end)
    return rule.mix(from, to, curve ? curve.evaluate(t) : t)
  }
}

/** A source can read other times but cannot replace its caller's environment. */
export interface EvaluationFrame<E = unknown> extends Reader {
  readonly time: number
  readonly environment: E
  base<T, V>(address: PropertyAddress<T, V>, target: T): V
  at(time: number): EvaluationFrame<E>
  compose<T, V>(address: PropertyAddress<T, V>, target: T, assemble: Compose<V>): V
}

/** A synchronous value provider. Track also works without a frame. */
export interface Source<T, V, E = unknown> {
  readonly address: PropertyAddress<T, V>
  readonly sample: (time: number, context: EvaluationFrame<E>) => V
}

/** Transform the sampled or inherited value without replacing its source. */
export class Expression<T, V, E = unknown> {
  constructor(readonly address: PropertyAddress<T, V>,
    readonly evaluate: (value: V, frame: EvaluationFrame<E>) => V) {
    Object.freeze(this)
  }
}

// Erase the value type only at the heterogeneous index boundary.
interface IndexedSource<E> {
  readonly address: { readonly key: string, readonly wholeKey?: string, readonly property: { readonly type: object } }
  readonly sample: (time: number, context: EvaluationFrame<E>) => unknown
}

interface IndexedExpression<E> {
  readonly address: IndexedSource<E>['address']
  readonly evaluate: (value: never, frame: EvaluationFrame<E>) => unknown
}

interface FrameOptions<E> {
  environment: E
  expressions?: Iterable<IndexedExpression<E>>
}

export type FrameArguments<E> = [FrameOptions<E>] | (undefined extends E ? [options?: Partial<FrameOptions<E>>] : never)

/** Immutable source lookup. A sparse overlay can shadow a committed index. */
export class SourceIndex<E = unknown> {
  private readonly sources: ReadonlyMap<string, IndexedSource<E>>
  private readonly groups = new Set<string>()

  constructor(sources: Iterable<IndexedSource<E>>, private readonly parent?: SourceIndex<E>) {
    this.sources = indexStages(sources, this.groups, 'track')
    Object.freeze(this)
  }

  get(key: string): IndexedSource<E> | undefined {
    return this.sources.get(key) ?? this.parent?.get(key)
  }

  hasChannels(key: string): boolean {
    return this.groups.has(key) || !!this.parent?.hasChannels(key)
  }
}

function indexStages<S extends { readonly address: { readonly key: string, readonly wholeKey?: string } }>(
  stages: Iterable<S>, groups: Set<string>, kind: string
): ReadonlyMap<string, S> {
  const index = new Map<string, S>()
  for (const stage of stages) {
    const { key, wholeKey } = stage.address
    if (index.has(key)) throw new Error('Duplicate ' + kind + ': ' + key)
    index.set(key, stage)
    if (wholeKey && wholeKey !== key) groups.add(wholeKey)
  }
  return index
}

/** One read-only time projection. at() shares the track index, never the frame cache. */
export class EvaluationContext<E = undefined> implements EvaluationFrame<E> {
  readonly environment: E
  private readonly sources: SourceIndex<E>
  private readonly expressionGroups?: ReadonlySet<string>
  private readonly expressions?: ReadonlyMap<string, IndexedExpression<E>>
  // Source and expression for the same address are independent evaluation stages.
  private readonly values = new Map<object, unknown>()
  private readonly pending = new Set<object>()
  private readonly stack: { depth: number }
  // Inherited channels see the parent formula at full precision.
  private readonly parentReader: Reader = { read: (address, target) => this.evaluate(address, target) }

  constructor(readonly time: number, tracks: Iterable<IndexedSource<E>> | SourceIndex<E> | EvaluationContext<E> = [],
    ...options: FrameArguments<E>) {
    finite(time)
    const previous = tracks instanceof EvaluationContext
    const config = options[0]
    // Only environments including undefined allow omitted inputs.
    this.environment = config && 'environment' in config ? config.environment as E
      : previous ? tracks.environment : undefined as E
    this.stack = previous ? tracks.stack : { depth: 0 }
    this.sources = previous ? tracks.sources : tracks instanceof SourceIndex ? tracks : new SourceIndex(tracks)
    if (config?.expressions) {
      const groups = new Set<string>()
      this.expressions = indexStages(config.expressions, groups, 'expression')
      this.expressionGroups = groups
    } else if (previous) {
      this.expressions = tracks.expressions
      this.expressionGroups = tracks.expressionGroups
    }
    Object.freeze(this)
  }

  at(time: number, environment: E = this.environment): EvaluationContext<E> {
    return new EvaluationContext<E>(time, this, { environment })
  }

  /** Normalize the whole once, after assembling active channels. */
  compose<T, V>(address: PropertyAddress<T, V>, target: T, assemble: Compose<V>): V {
    if (address.channel !== undefined) throw new Error('Expected a whole property')
    const base = this.evaluate(address, target)
    const active = this.sources.hasChannels(address.key) || this.expressionGroups?.has(address.key)
    const result = active ? assemble(base, channel => {
      const part = channel.address(address)
      if (this.sources.get(part.key) || this.expressions?.has(part.key)) return this.read(part, target)
      return channel.get(base)
    }) : base
    return address.property.normalize ? address.property.normalize(result, target) : result
  }

  /** Skip only this address's expression. A missing channel inherits the evaluated parent. */
  base<T, V>(address: PropertyAddress<T, V>, target: T): V {
    const source = this.sources.get(address.key)
    if (!source) return address.inherit(this.parentReader, target)
    address.checkType(source.address.property)
    return this.resolve(source, address, target)
  }

  read<T, V>(address: PropertyAddress<T, V>, target: T): V {
    const value = this.evaluate(address, target)
    return address.property.normalize ? address.property.normalize(value, target) : value
  }

  private evaluate<T, V>(address: PropertyAddress<T, V>, target: T): V {
    const expression = this.expressions?.get(address.key)
    if (!expression) return this.base(address, target)
    address.checkType(expression.address.property)
    return this.resolve(expression, address, target)
  }

  private resolve<T, V>(stage: IndexedSource<E> | IndexedExpression<E>,
    address: PropertyAddress<T, V>, target: T): V {
    if (this.values.has(stage)) return this.values.get(stage) as V
    if (this.pending.has(stage)) throw new Error('Circular evaluation: ' + stage.address.key)
    // at() has a fresh cache, so a recursive time offset also needs a bound.
    if (this.stack.depth >= 256) throw new RangeError('Evaluation depth exceeded: ' + stage.address.key)
    this.pending.add(stage)
    this.stack.depth++
    try {
      const value = 'sample' in stage ? stage.sample(this.time, this)
        : (stage as Expression<T, V, E>).evaluate(this.base(address, target), this)
      this.values.set(stage, value)
      return value as V
    } finally {
      this.stack.depth--
      this.pending.delete(stage)
    }
  }
}
