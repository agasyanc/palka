import { Watcher, report } from 'palka/events'

/** A snapshot of the entry, not a copy of its payload. */
export type Asset<T> = Readonly<{ id: string, version: number } & (
  { state: 'idle' } | { state: 'loading' } |
  { state: 'ready', value: T } | { state: 'error', error: unknown }
)>

// Keep the public declaration usable with --lib ES2022 as well as native fetch.
type AssetSignal = typeof globalThis extends { AbortSignal: { prototype: infer S } }
  ? S : { readonly aborted: boolean }
export type AssetLoader<T> = (signal: AssetSignal) => T | PromiseLike<T>
type Release<T> = (value: T) => void

interface Entry<T> {
  snapshot: Asset<T>
  loader?: AssetLoader<T>
  release?: Release<T>
  pending?: { promise: Promise<T>, abort(): void }
}

function release<T>(entry: Entry<T>, value: T): void {
  try { entry.release?.(value) } catch (error) { report(error) }
}

/** Per-document resources. Load explicitly outside the synchronous render pass. */
export class Assets<T = unknown> {
  private entries = new Map<string,Entry<T>>()
  private events = new Watcher()
  private serial = 0
  private disposed = false

  get size(): number { return this.entries.size }
  get(id: string): Asset<T> | undefined { return this.entries.get(id)?.snapshot }

  /** Re-read the current snapshot by ID. Removal also triggers invalidation. */
  watch(handler: (id: string) => void): () => void {
    this.checkOpen()
    return this.events.watch('change',handler)
  }

  private checkOpen(): void {
    if (this.disposed) throw new Error('Assets disposed')
  }

  private install(id: string, entry: Entry<T>): void {
    this.checkOpen()
    if (typeof id !== 'string' || !id.trim()) throw new TypeError('Expected an asset ID')
    const old = this.entries.get(id)
    this.entries.set(id,entry)
    if (old) this.retire(old)
    if (this.entries.get(id) === entry) this.events.fire('change',id)
  }

  register(id: string, value: T, dispose?: Release<T>): void {
    const old = this.get(id)
    if (old?.state === 'ready' && old.value === value) return
    this.install(id,{snapshot:Object.freeze({id,version:++this.serial,state:'ready',value}),release:dispose})
  }

  lazy(id: string, loader: AssetLoader<T>, dispose?: Release<T>): void {
    if (typeof loader !== 'function') throw new TypeError('Expected an asset loader')
    this.install(id,{snapshot:Object.freeze({id,version:++this.serial,state:'idle'}),loader,release:dispose})
  }

  /** Share the in-flight promise. Calling load again after failure starts a new attempt. */
  load(id: string): Promise<T> {
    const entry = this.entries.get(id)
    if (!entry) return Promise.reject(new Error('Unknown asset: '+id))
    if (entry.pending) return entry.pending.promise
    if (entry.snapshot.state === 'ready') return Promise.resolve(entry.snapshot.value)
    const loader = entry.loader!
    const controller = new AbortController()
    const {signal} = controller
    const promise = new Promise<T>((resolve,reject) => {
      // Publish the request before invoking user code, including synchronous loaders.
      Promise.resolve().then(() => {
        if (signal.aborted) throw signal.reason
        return loader(signal)
      }).then(value => {
        if (signal.aborted) {
          release(entry,value)
          return
        }
        entry.pending = undefined
        entry.snapshot = Object.freeze({id,version:++this.serial,state:'ready',value})
        resolve(value)
        this.events.fire('change',id)
      },error => {
        if (signal.aborted) return
        entry.pending = undefined
        entry.snapshot = Object.freeze({id,version:++this.serial,state:'error',error})
        reject(error)
        this.events.fire('change',id)
      })
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
    })
    entry.pending = {promise,abort:()=>controller.abort()}
    entry.snapshot = Object.freeze({id,version:++this.serial,state:'loading'})
    this.events.fire('change',id)
    return promise
  }

  /** Stop a shared request, including requests whose producer ignores the signal. */
  cancel(id: string): boolean {
    const entry = this.entries.get(id)
    if (!entry?.pending) return false
    const pending = entry.pending
    entry.pending = undefined
    entry.snapshot = Object.freeze({id,version:++this.serial,state:'idle'})
    pending.abort()
    if (this.entries.get(id) === entry) this.events.fire('change',id)
    return true
  }

  /** Evict decoded data while retaining the loader for the next request. */
  unload(id: string): boolean {
    const entry = this.entries.get(id)
    if (!entry?.loader || entry.snapshot.state === 'idle') return false
    if (entry.pending) return this.cancel(id)
    const old = entry.snapshot
    entry.snapshot = Object.freeze({id,version:++this.serial,state:'idle'})
    if (old.state === 'ready') release(entry,old.value)
    if (this.entries.get(id) === entry) this.events.fire('change',id)
    return true
  }

  /** Invalidate derived data after an in-place edit, e.g. one brush stroke. */
  touch(id: string): void {
    const entry = this.entries.get(id)
    if (!entry || entry.snapshot.state !== 'ready') throw new Error('Asset not ready: '+id)
    entry.snapshot = Object.freeze({...entry.snapshot,version:++this.serial})
    this.events.fire('change',id)
  }

  private retire(entry: Entry<T>): void {
    entry.pending?.abort()
    if (entry.snapshot.state === 'ready') release(entry,entry.snapshot.value)
  }

  remove(id: string): boolean {
    const entry = this.entries.get(id)
    if (!entry) return false
    this.entries.delete(id)
    this.retire(entry)
    if (!this.entries.has(id)) this.events.fire('change',id)
    return true
  }

  clear(): void {
    for (const [id,entry] of Array.from(this.entries)) {
      if (this.entries.get(id) === entry) this.remove(id)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.clear()
    this.events = new Watcher()
  }
}
