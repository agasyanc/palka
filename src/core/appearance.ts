import { Watcher } from 'palka/events'
import { Paint, type PaintInput } from 'palka/paint'

export interface AppearanceItemOptions {
  readonly id?: string
  readonly visible?: boolean
  readonly opacity?: number
  readonly blendMode?: string
}

function name(value: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Expected a non-empty name or ID')
  return value
}

function finite(value: number, min = -Infinity, max = Infinity): number {
  if (!Number.isFinite(value) || value < min || value > max) throw new RangeError('Invalid appearance value')
  return value
}

/** One bottom-to-top drawing operation. Subclasses freeze their data and instance. */
export abstract class AppearanceItem {
  abstract readonly kind: string
  readonly id: string
  readonly visible: boolean
  readonly opacity: number
  readonly blendMode: string

  protected constructor({id = crypto.randomUUID(), visible = true, opacity = 1, blendMode = 'normal'}: AppearanceItemOptions) {
    this.id = name(id)
    if (typeof visible !== 'boolean') throw new TypeError('Expected boolean visibility')
    this.visible = visible
    this.opacity = finite(opacity, 0, 1)
    this.blendMode = name(blendMode)
  }
}

interface PaintOptions extends AppearanceItemOptions {
  readonly paint: PaintInput
}

export interface FillOptions extends PaintOptions {
  readonly rule?: 'nonzero' | 'evenodd'
}

export interface StrokeOptions extends PaintOptions {
  readonly width?: number
  readonly cap?: 'butt' | 'round' | 'square'
  readonly join?: 'miter' | 'round' | 'bevel'
  readonly miterLimit?: number
  readonly dash?: readonly number[]
  readonly dashOffset?: number
}

type Changes<T> = Partial<Omit<T, 'id'>>

const solidLine: readonly number[] = Object.freeze([])

function pattern(dash: readonly number[]): readonly number[] {
  if (!Array.isArray(dash)) throw new TypeError('Expected a dash array')
  if (!dash.length) return solidLine
  for (const length of dash) finite(length, 0)
  return Object.isFrozen(dash) ? dash : Object.freeze([...dash])
}

// Compare only the supplied fields. Never allow a patch to change identity or kind.
function changed(item: Fill | Stroke, patch: object): boolean {
  let different = false
  for (const key of Object.keys(patch)) {
    if (key === 'id' || key === 'kind' || !Object.prototype.hasOwnProperty.call(item, key))
      throw new TypeError('Invalid ' + item.kind + ' field: ' + key)
    const next = Reflect.get(patch, key)
    const old = Reflect.get(item, key)
    if (next == null) throw new TypeError('Missing value for ' + key)
    if (old === next) continue
    if (key === 'paint' && item.paint.equals(Paint.from(next))) continue
    if (key === 'dash' && Array.isArray(next) && next.length === old.length &&
      old.every((v: number, i: number) => v === next[i])) continue
    different = true
  }
  return different
}

export class Fill extends AppearanceItem {
  readonly kind = 'fill'
  readonly paint: Paint
  readonly rule: 'nonzero' | 'evenodd'

  constructor(options: FillOptions) {
    super(options)
    this.paint = Paint.from(options.paint)
    const {rule = 'nonzero'} = options
    if (rule !== 'nonzero' && rule !== 'evenodd') throw new TypeError('Invalid fill rule')
    this.rule = rule
    Object.freeze(this)
  }

  with(patch: Changes<FillOptions>): Fill {
    if (!changed(this, patch)) return this
    return new Fill({
      id: this.id, paint: patch.paint ?? this.paint, rule: patch.rule ?? this.rule,
      visible: patch.visible ?? this.visible, opacity: patch.opacity ?? this.opacity,
      blendMode: patch.blendMode ?? this.blendMode
    })
  }
}

export class Stroke extends AppearanceItem {
  readonly kind = 'stroke'
  readonly paint: Paint
  readonly width: number
  readonly cap: 'butt' | 'round' | 'square'
  readonly join: 'miter' | 'round' | 'bevel'
  readonly miterLimit: number
  readonly dash: readonly number[]
  readonly dashOffset: number

  constructor(options: StrokeOptions) {
    super(options)
    const {width = 1, cap = 'butt', join = 'miter', miterLimit = 10, dash = solidLine, dashOffset = 0} = options
    if (cap !== 'butt' && cap !== 'round' && cap !== 'square') throw new TypeError('Invalid stroke cap')
    if (join !== 'miter' && join !== 'round' && join !== 'bevel') throw new TypeError('Invalid stroke join')
    this.paint = Paint.from(options.paint)
    this.width = finite(width, 0)
    this.cap = cap
    this.join = join
    this.miterLimit = finite(miterLimit, 1)
    this.dash = pattern(dash)
    this.dashOffset = finite(dashOffset)
    Object.freeze(this)
  }

  with(patch: Changes<StrokeOptions>): Stroke {
    if (!changed(this, patch)) return this
    return new Stroke({
      id: this.id, paint: patch.paint ?? this.paint, width: patch.width ?? this.width,
      visible: patch.visible ?? this.visible, opacity: patch.opacity ?? this.opacity,
      blendMode: patch.blendMode ?? this.blendMode,
      cap: patch.cap ?? this.cap, join: patch.join ?? this.join,
      miterLimit: patch.miterLimit ?? this.miterLimit,
      dash: patch.dash ?? this.dash, dashOffset: patch.dashOffset ?? this.dashOffset
    })
  }
}

function checkItem(item: AppearanceItem): void {
  if (!item || !Object.isFrozen(item)) throw new TypeError('Expected a frozen appearance item')
  name(item.id)
  name(item.kind)
  if (!(item instanceof Fill || item instanceof Stroke)) {
    if (typeof item.visible !== 'boolean') throw new TypeError('Expected boolean visibility')
    finite(item.opacity, 0, 1)
    name(item.blendMode)
  }
}

// Edits already validated the one changed item. Keep just the ordered array in snapshots.
function stack(items: AppearanceItem[]): Appearance {
  const result = Object.create(Appearance.prototype)
  result.items = Object.freeze(items)
  return Object.freeze(result)
}

/** Immutable stack. Index zero is drawn first. IDs are local to this stack. */
export class Appearance implements Iterable<AppearanceItem> {
  readonly items: readonly AppearanceItem[]

  constructor(items: readonly AppearanceItem[] = []) {
    const ids = new Set<string>()
    this.items = Object.freeze([...items])
    for (const item of this.items) {
      checkItem(item)
      if (ids.has(item.id)) throw new Error('Duplicate appearance ID: ' + item.id)
      ids.add(item.id)
    }
    Object.freeze(this)
  }

  [Symbol.iterator](): IterableIterator<AppearanceItem> { return this.items[Symbol.iterator]() }

  get(id: string): AppearanceItem | undefined { return this.items.find(item => item.id === id) }

  private index(id: string): number {
    const index = this.items.findIndex(item => item.id === id)
    if (index < 0) throw new RangeError('Unknown appearance ID: ' + id)
    return index
  }

  append(item: AppearanceItem): Appearance { return this.insert(item, this.items.length) }

  insert(item: AppearanceItem, index: number): Appearance {
    if (!Number.isInteger(index) || index < 0 || index > this.items.length) throw new RangeError('Invalid insertion index')
    checkItem(item)
    if (this.get(item.id)) throw new Error('Duplicate appearance ID: ' + item.id)
    const items = [...this.items]
    items.splice(index, 0, item)
    return stack(items)
  }

  remove(id: string): Appearance {
    const index = this.index(id)
    const items = [...this.items]
    items.splice(index, 1)
    return stack(items)
  }

  /** Destination is the final index after removal. */
  move(id: string, index: number): Appearance {
    const from = this.index(id)
    if (!Number.isInteger(index) || index < 0 || index >= this.items.length) throw new RangeError('Invalid move index')
    if (from === index) return this
    const items = [...this.items]
    items.splice(from, 1)
    items.splice(index, 0, this.items[from])
    return stack(items)
  }

  /** Replace a custom item or apply a typed item.with(...) edit. */
  replace(item: AppearanceItem): Appearance {
    const index = this.index(item.id)
    const old = this.items[index]
    if (item === old) return this
    if ((old instanceof Fill && item instanceof Fill) || (old instanceof Stroke && item instanceof Stroke)) {
      const {id, kind, ...fields} = item
      if (!changed(old, fields)) return this
    }
    return this.replaceAt(index, item)
  }

  update(id: string, patch: Changes<FillOptions> | Changes<StrokeOptions>): Appearance {
    const index = this.index(id)
    const item = this.items[index]
    if (item instanceof Fill) return this.replaceAt(index, item.with(patch))
    if (item instanceof Stroke) return this.replaceAt(index, item.with(patch))
    throw new TypeError('Use replace() for custom appearance items')
  }

  private replaceAt(index: number, item: AppearanceItem): Appearance {
    const old = this.items[index]
    if (item === old) return this
    checkItem(item)
    if (old.kind !== item.kind || old.id !== item.id) throw new TypeError('Appearance identity changed')
    const items = [...this.items]
    items[index] = item
    return stack(items)
  }
}

/** One document resource. History for the resource stores only the immutable stack. */
export class Style {
  readonly id: string
  #appearance: Appearance
  #events = new Watcher()

  constructor(appearance: Appearance, id: string = crypto.randomUUID()) {
    if (!(appearance instanceof Appearance)) throw new TypeError('Expected an appearance')
    this.id = name(id)
    this.#appearance = appearance
    // A reference in an owner's snapshot compares by stable ID, never by listeners or paint.
    Object.freeze(this)
  }

  get appearance(): Appearance { return this.#appearance }

  set appearance(value: Appearance) {
    if (!(value instanceof Appearance)) throw new TypeError('Expected an appearance')
    if (value === this.#appearance) return
    this.#appearance = value
    this.#events.fire('change', value)
  }

  watch(handler: (appearance: Appearance) => void): () => void {
    return this.#events.watch('change', handler)
  }

  captureSnapshot(): Appearance { return this.appearance }
  applySnapshot(value: Appearance): void { this.appearance = value }
}
