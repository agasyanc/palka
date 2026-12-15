export type ClipboardValue = string | Uint8Array | ArrayBuffer
type MaybeAsync<T> = T | PromiseLike<T>
type Producer = () => MaybeAsync<ClipboardValue | null>

function format(type: string): string {
  const key = type.trim().toLowerCase()
  if (!key) throw new TypeError('Expected a clipboard format')
  return key
}

/** One copy, with independently memoized representations. Null means declined. */
export class ClipboardData {
  private entries = new Map<string, string | Producer | Promise<ClipboardValue | null>>()

  get types(): readonly string[] { return Array.from(this.entries.keys()) }

  has(type: string): boolean { return this.entries.has(format(type)) }

  set(type: string, value: ClipboardValue | Producer): this {
    this.entries.set(format(type), typeof value === 'object' ? Promise.resolve(value) : value)
    return this
  }

  /** Inspect an immediate string during a synchronous paste event without running a producer. */
  getText(type = 'text/plain'): string | undefined {
    const entry = this.entries.get(format(type))
    return typeof entry === 'string' ? entry : undefined
  }

  get(type: string): Promise<ClipboardValue | null> {
    const key = format(type)
    const entry = this.entries.get(key)
    if (typeof entry !== 'function') return Promise.resolve(entry ?? null)
    // Replace the producer before running it, sharing pending work and releasing its closure.
    const result = Promise.resolve().then(entry)
    this.entries.set(key, result)
    return result
  }
}

/** Implement either direction or both. Treat snapshots and binary values as read-only. */
export abstract class ClipboardCodec<T, Context = void> {
  abstract readonly type: string
  encode?(snapshot: T, context?: Context): MaybeAsync<ClipboardValue | null>
  decode?(value: ClipboardValue, context?: Context): MaybeAsync<T | null>
}

export interface ClipboardReadOptions<Context = void> {
  formats?: readonly string[]
  context?: Context
}

export type ClipboardResult<T> =
  | { status: 'ok'; type: string; value: T }
  | { status: 'unsupported' }
  | { status: 'invalid'; type: string; error?: unknown }
  | { status: 'unavailable'; type: string; error: unknown }

/** Each instance owns its codecs and optional last copy. No system clipboard access. */
export class Clipboard<T, Context = void> {
  private codecs = new Map<string, { codec: ClipboardCodec<T, Context> }>()
  private stored = new ClipboardData()

  constructor(private readonly snapshot: (value: T) => T = value => structuredClone(value)) {}

  register(codec: ClipboardCodec<T, Context>): () => void {
    const key = format(codec.type)
    if (!codec.encode && !codec.decode) throw new TypeError('Expected an encoder or decoder')
    const entry = { codec }
    this.codecs.set(key, entry)
    return () => { if (this.codecs.get(key) === entry) this.codecs.delete(key) }
  }

  /** Capture once now. Each producer keeps its original codec even after replacement. */
  encode(value: T, context?: Context): ClipboardData {
    const data = new ClipboardData()
    const snapshot = this.snapshot(value)
    for (const [type, { codec }] of this.codecs) {
      const encode = codec.encode
      if (encode) data.set(type, () => encode.call(codec, snapshot, context))
    }
    return data
  }

  copy(value: T, context?: Context): ClipboardData {
    return this.stored = this.encode(value, context)
  }

  clear(): void { this.stored = new ClipboardData() }

  /** Prefer explicit formats, otherwise registration order. Never mix two copies. */
  async read(data = this.stored, options: ClipboardReadOptions<Context> = {}): Promise<ClipboardResult<T>> {
    const types = options.formats ? new Set(options.formats.map(format)) : this.codecs.keys()
    // Changing plugins mid-read must not change the remaining candidates.
    const candidates = Array.from(types, type => [type, this.codecs.get(type)?.codec] as const)
    let declined: string | undefined
    for (const [type, codec] of candidates) {
      if (!codec?.decode || !data.has(type)) continue
      let raw: ClipboardValue | null
      try {
        raw = await data.get(type)
      } catch (error) {
        return { status: 'unavailable', type, error }
      }
      if (raw === null) continue
      try {
        const value = await codec.decode(raw, options.context)
        if (value !== null) return { status: 'ok', type, value }
        declined ??= type
      } catch (error) {
        return { status: 'invalid', type, error }
      }
    }
    return declined ? { status: 'invalid', type: declined } : { status: 'unsupported' }
  }
}
