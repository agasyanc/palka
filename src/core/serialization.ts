import type { ClassKey } from 'palka/registry'

export type SerializedValue = null | boolean | number | string | readonly SerializedValue[] |
  { readonly [key: string]: SerializedValue }

export type SerializedRecord = {
  readonly type: string
  readonly version: number
  readonly data: SerializedValue
}

/** Stable within one document. Local values do not need an identity. */
export type Reference = { readonly space: string, readonly id: string }
export type ReferencedRecord = Reference & SerializedRecord

/** An unavailable schema is distinct from a malformed value in a known schema. */
export class UnsupportedRecordError extends Error {
  constructor(message: string, readonly type: string, readonly version?: number) {
    super(message)
    this.name = 'UnsupportedRecordError'
  }
}

/** A trusted adapter for one concrete class. Decode must validate its own fields. */
export abstract class Codec<T extends object> {
  abstract readonly type: string
  abstract readonly version: number
  readonly space?: string
  id?(value: T): string
  abstract encode(value: T, context: EncodeContext): SerializedValue
  abstract decode(data: unknown, context: DecodeContext): T
}

/** Convert the payload from one version to the next without changing the input. */
export type Migration = (data: unknown) => SerializedValue

interface Entry {
  prototype: object
  type: string
  version: number
  space?: string
  codec: Codec<object>
  steps: Map<number, Migration>
}

function validType(type: unknown): type is string {
  return typeof type === 'string' && type.length > 0 && type.trim() === type
}

function validVersion(version: unknown): version is number {
  return typeof version === 'number' && Number.isSafeInteger(version) && version > 0
}

const classes = Symbol('classes')
const types = Symbol('types')

/** One registry per application or file format. No implicit prototype fallback. */
export class Serializer {
  readonly [classes] = new Map<object, Entry>()
  readonly [types] = new Map<string, Entry>()

  register<T extends object>(model: ClassKey<T>, codec: Codec<T>): () => void {
    const { prototype } = model
    const { type, version, space } = codec
    if (typeof model !== 'function' || !prototype || !validType(type) || !validVersion(version) ||
        (space === undefined ? codec.id !== undefined : !validType(space) || typeof codec.id !== 'function') ||
        typeof codec.encode !== 'function' || typeof codec.decode !== 'function')
      throw new TypeError('Invalid codec registration')
    if (this[classes].has(prototype) || this[types].has(type)) throw new Error('Duplicate codec: ' + type)
    const entry: Entry = { prototype, type, version, space, codec, steps: new Map() }
    this[classes].set(prototype, entry)
    this[types].set(type, entry)
    return () => {
      if (this[types].get(type) !== entry) return
      this[types].delete(type)
      this[classes].delete(prototype)
    }
  }

  /** Steps belong to the registration and expire when its codec is removed. */
  migrate(type: string, from: number, step: Migration): void {
    const entry = this[types].get(type)
    if (!entry) throw new Error('Unknown type: ' + type)
    if (!validVersion(from) || from >= entry.version || typeof step !== 'function')
      throw new TypeError('Invalid migration for ' + type)
    if (entry.steps.has(from)) throw new Error('Duplicate migration for ' + type + ' v' + from)
    entry.steps.set(from, step)
  }

  encode(value: object): SerializedRecord {
    const context = new EncodeContext(this)
    const record = context.encode(value)
    if (context.records.length) throw new Error('Shared references require an EncodeContext')
    return record
  }

  decode<T extends object>(record: unknown, expected: ClassKey<T>): T
  decode(record: unknown): object
  decode(record: unknown, expected?: ClassKey<object>): object {
    const context = new DecodeContext(this, [])
    return expected ? context.decode(record, expected) : context.decode(record)
  }
}

function reference(input: unknown): Reference {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !('space' in input) || !validType(input.space) || !('id' in input) || !validType(input.id))
    throw new TypeError('Invalid reference')
  return Object.freeze({ space: input.space, id: input.id })
}

function insert<T>(index: Map<string, Map<string, T>>, {space, id}: Reference, value: T): void {
  let rows = index.get(space)
  if (!rows) index.set(space, rows = new Map())
  if (rows.has(id)) throw new Error('Duplicate reference: ' + space + '/' + id)
  rows.set(id, value)
}

/** One synchronous write. Collect roots before reading the completed table. */
export class EncodeContext {
  private readonly seen = new Map<object, Reference>()
  private readonly index = new Map<string, Map<string, object>>()
  private readonly rows: ReferencedRecord[] = []
  private readonly active = new Set<object>()

  constructor(private readonly serializer: Serializer) {}

  get records(): readonly ReferencedRecord[] { return this.rows.slice() }

  private entry(value: object): Entry {
    const entry = this.serializer[classes].get(Object.getPrototypeOf(value))
    if (!entry) throw new Error('Unregistered class')
    return entry
  }

  ref(value: object): Reference {
    const known = this.seen.get(value)
    if (known) return known
    if (this.active.has(value)) throw new Error('Cyclic reference')
    const entry = this.entry(value)
    const { space, codec } = entry
    if (!space || !codec.id) throw new TypeError('Codec has no reference identity')
    const key = reference({space, id: codec.id(value)})
    insert(this.index, key, value)
    try {
      const row = this.write(value, entry)
      this.rows.push({...key, ...row})
      this.seen.set(value, key)
      return key
    } catch (error) {
      this.index.get(space)?.delete(key.id)
      throw error
    }
  }

  encode(value: object): SerializedRecord {
    if (this.active.has(value)) throw new Error('Cyclic reference')
    return this.write(value, this.entry(value))
  }

  private write(value: object, entry: Entry): SerializedRecord {
    this.active.add(value)
    try {
      const { type, version, codec } = entry
      const data = codec.encode(value, this)
      if (data === undefined) throw new TypeError('Missing data for ' + type)
      return { type, version, data }
    } finally {
      this.active.delete(value)
    }
  }
}

interface Row {
  key: Reference
  record: unknown
  value?: object
  resolving?: boolean
}

/** Index first, then construct each reachable object once, on demand. */
export class DecodeContext {
  private readonly index = new Map<string, Map<string, Row>>()
  private current?: Reference

  constructor(private readonly serializer: Serializer, records: readonly unknown[]) {
    if (!Array.isArray(records)) throw new TypeError('Expected a record table')
    for (const record of records) {
      const key = reference(record)
      insert(this.index, key, {key, record})
    }
  }

  /** Undefined inside an inline codec, even when its parent is referenced. */
  get reference(): Reference | undefined { return this.current }

  resolve<T extends object>(input: unknown, expected: ClassKey<T>): T
  resolve(input: unknown): object
  resolve(input: unknown, expected?: ClassKey<object>): object {
    const {space, id} = reference(input)
    const row = this.index.get(space)?.get(id)
    if (!row) throw new Error('Missing reference: ' + space + '/' + id)
    if (row.resolving) throw new Error('Cyclic reference: ' + space + '/' + id)
    if (row.value) {
      if (expected && Object.getPrototypeOf(row.value) !== expected.prototype)
        throw new TypeError('Unexpected type for ' + space + '/' + id)
      return row.value
    }
    row.resolving = true
    try {
      return row.value = this.read(row.record, expected, row.key)
    } finally {
      row.resolving = false
    }
  }

  decode<T extends object>(record: unknown, expected: ClassKey<T>): T
  decode(record: unknown): object
  decode(record: unknown, expected?: ClassKey<object>): object {
    return this.read(record, expected)
  }

  private read(record: unknown, expected?: ClassKey<object>, key?: Reference): object {
    if (!record || typeof record !== 'object' || Array.isArray(record) ||
        !('type' in record) || !('version' in record) || !('data' in record) || record.data === undefined)
      throw new TypeError('Invalid serialized record')
    const { type, version } = record
    if (!validType(type) || !validVersion(version)) throw new TypeError('Invalid type or version')
    const entry = this.serializer[types].get(type)
    if (!entry) throw new UnsupportedRecordError('Unknown type: ' + type, type, version)
    if (expected && entry.prototype !== expected.prototype) throw new TypeError('Unexpected type: ' + type)
    if (version > entry.version) throw new UnsupportedRecordError('Unknown ' + type + ' version: ' + version, type, version)
    if (key && key.space !== entry.space) throw new TypeError('Unexpected reference space for ' + type)
    let data: unknown = record.data
    for (let v = version; v < entry.version; v++) {
      const step = entry.steps.get(v)
      if (!step) throw new UnsupportedRecordError('Missing migration for ' + type + ' v' + v, type, version)
      data = step(data)
      if (data === undefined) throw new TypeError('Missing migration result for ' + type + ' v' + v)
    }
    const parent = this.current
    this.current = key
    let value: object
    try {
      value = entry.codec.decode(data, this)
    } finally {
      this.current = parent
    }
    if (!value || Object.getPrototypeOf(value) !== entry.prototype)
      throw new TypeError('Incorrect decoded class for ' + type)
    if (key && entry.codec.id?.(value) !== key.id) throw new TypeError('Incorrect decoded ID for ' + type)
    return value
  }
}

type Fields = { readonly [name: string]: SerializedValue }
type Restore = (current: SerializedValue) => SerializedValue

function fields(value: SerializedValue): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function copyJSON(value: SerializedValue): SerializedValue {
  return JSON.parse(JSON.stringify(value))
}

function identity(value: SerializedValue): string | undefined {
  if (fields(value) && typeof value.id === 'string') return JSON.stringify([value.space, value.id])
}

// A normal write is the ownership mask. Retain only data the writer did not emit.
function capture(original: SerializedValue, known: SerializedValue): Restore | undefined {
  if (Array.isArray(original) && Array.isArray(known)) {
    if (!original.length || identity(original[0]) === undefined) return
    const index = new Map<string, SerializedValue>()
    for (const value of known) {
      const key = identity(value)
      if (key === undefined || index.has(key)) throw new Error('Expected unique array IDs')
      index.set(key, value)
    }
    const seen = new Set<string>()
    const changes = new Map<string, Restore>()
    const hidden = new Map<string, { at: number, value: SerializedValue }>()
    for (let at = 0; at < original.length; at++) {
      const value = original[at]
      const key = identity(value)
      if (key === undefined || seen.has(key)) throw new Error('Expected unique array IDs')
      seen.add(key)
      const before = index.get(key)
      if (before === undefined) hidden.set(key, {at, value: copyJSON(value)})
      else {
        const restore = capture(value, before)
        if (restore) changes.set(key, restore)
      }
    }
    if (!changes.size && !hidden.size) return
    return current => {
      if (!Array.isArray(current)) return current
      const result: SerializedValue[] = []
      const pending = hidden.values()
      let next = pending.next()
      for (const value of current) {
        const key = identity(value)
        if (key === undefined || hidden.has(key)) throw new Error('Conflicting preserved ID')
        while (!next.done && next.value.at === result.length) {
          result.push(copyJSON(next.value.value))
          next = pending.next()
        }
        const restore = changes.get(key)
        result.push(restore ? restore(value) : value)
      }
      while (!next.done) {
        result.push(copyJSON(next.value.value))
        next = pending.next()
      }
      return result
    }
  }
  if (!fields(original) || !fields(known)) return
  const extra: [string, SerializedValue][] = []
  const nested = new Map<string, Restore>()
  for (const name of Object.keys(original)) {
    if (!Object.prototype.hasOwnProperty.call(known, name)) extra.push([name, copyJSON(original[name])])
    else {
      const restore = capture(original[name], known[name])
      if (restore) nested.set(name, restore)
    }
  }
  if (!extra.length && !nested.size) return
  const {type, kind, version} = known
  return current => {
    if (!fields(current) || current.type !== type || current.kind !== kind || current.version !== version) return current
    const result = {...current}
    for (const [name, value] of extra) {
      if (!Object.prototype.hasOwnProperty.call(current, name))
        Object.defineProperty(result, name, {value: copyJSON(value), enumerable: true, writable: true, configurable: true})
    }
    for (const [name, restore] of nested) {
      if (Object.prototype.hasOwnProperty.call(current, name)) result[name] = restore(current[name])
    }
    return result
  }
}

/** Per-document extras for JSON objects and lists keyed by (space, id). */
export class PreservedData {
  private readonly restore?: Restore

  constructor(original: SerializedValue, known: SerializedValue) {
    this.restore = capture(original, known)
  }

  get empty(): boolean { return !this.restore }

  apply(current: SerializedValue): SerializedValue {
    return this.restore ? this.restore(current) : current
  }
}
