# Assets

[Open Assets](https://agasyanc.github.io/palka/#assets) · [Example source](../examples/assets.js) · [Paint](paint.md) · [Installation](integrations.md)

Use one `Assets<T>` store per document or workspace. Keep stable IDs in the
document and the loaded values in the store. A second viewport can share the
same store and build its own rendering resources.

The module imports only `palka/events`. It runs without a DOM. Lazy loading
requires a runtime with AbortController, such as a modern browser or Node.
Use `@agasyanc/palka/assets` for the scoped package.

## Try three sources

1. **Image** — choose **Load PNG**. The gallery decodes the Palka logo into an
   ImageBitmap. **Unload** releases it and keeps its loader. Try loading it again.
2. **Bitmap** — draw across the tile, press **Stamp** or focus the canvas and
   press Enter or Space. The display reads pixels from the same OffscreenCanvas
   each time its version changes. **Clear** erases the pixels in place.
3. **Texture** — press **Play**, pause and scrub the four-second loop. The
   renderer samples a procedural wave at an explicit time. Seeking back to
   the same frame produces the same pixels without modifying the source.

## Load on demand

```ts
import { Assets } from 'palka/assets'

const images = new Assets<ImageBitmap>()
images.lazy('cover', async signal => {
  const response = await fetch('/art/cover.png', { signal })
  if (!response.ok) throw new Error('Image unavailable')
  return createImageBitmap(await response.blob())
}, image => image.close())

const stop = images.watch(id => {
  const current = images.get(id)
  // Request a redraw here, including when current is undefined after removal.
  console.log(id, current?.state)
})

try {
  const [a, b] = await Promise.all([images.load('cover'), images.load('cover')])
  console.assert(a === b)
} catch (error) {
  if (images.get('cover')?.state === 'error') console.error(error)
}

// When no consumer needs the decoded pixels, keep the loader for a later visit.
images.unload('cover')
stop()
images.dispose()
```

`get(id)` is synchronous and never starts work. It returns undefined for
unknown IDs. A registered entry has a stable ID and a frozen state snapshot.

| State | Read | Next action |
| --- | --- | --- |
| `idle` | Loader registered | Call `load(id)` when needed |
| `loading` | Request in flight | Share its promise or show a placeholder |
| `ready` | `value` | Draw synchronously |
| `error` | `error` | Retry explicitly with `load(id)` |

Start loads outside the render loop and handle promise rejections.
`cancel(id)` rejects the shared request for **all** consumers with AbortError
and returns the entry to idle. A view that closes should unsubscribe with
`stop()` and leave shared work running for other views. A late value returned
by a loader that ignored cancellation is released and never published.
Replacing or removing the ID also cancels outstanding work.

## Mutable data and caches

```js
import { Assets } from 'palka/assets'

const assets = new Assets()
const pixels = new Uint8Array(256)
assets.register('mask', pixels)
const before = assets.get('mask')
pixels[7] = 255
assets.touch('mask')
const after = assets.get('mask')
console.assert(after.value === before.value && after.version > before.version)
```

Versions are monotonic within a store, including across removal and
re-registration. Treat them as invalidation tokens, not frame numbers or
persistent revisions. A snapshot holds a reference to its payload. Record
pixel deltas separately for Undo. Call `touch(id)` once per visible batch of
changes, including history restoration. Only ready entries can be touched.

Use [RenderCache](scene.md) for garbage-collected derivatives. Keep GPU
textures per renderer and release them on eviction or context teardown.
A resource ID alone cannot distinguish multiple versions or render contexts.

## Saving a drawing

The [Studio document example](serialization.md#studio-images-and-patterns)
pairs runtime entries with persistent embedded bytes, external links or missing
IDs. It reconstructs a fresh store on open and retains the original sources
through failed loads, retries, eviction and undo.

## Use a bitmap in a fill or stroke

Pass a typed image store to [CanvasPaint](paint.md#images-and-patterns).
The renderer reads only ready entries. Notify it with `touch(id)` after a
canvas edit. Keep the data registered while local, linked or historical
paints reference it. Replacing an asset under the same ID changes the
content for all its consumers, including detached styles. Give independent
pixel edits a separate ID.

## Time-dependent values

```js
assets.register('wave', time => Math.sin(time * Math.PI / 2))
const wave = assets.get('wave')
if (wave?.state === 'ready') {
  const sample = wave.value
  console.log(sample(0), sample(1), sample(0))
}
```

`register` accepts a function as data. Only `lazy` treats a function as a
loader. The example uses a Canvas 2D generator. A shader adapter could use
the same pattern with its own compiled program and uniforms. The application
supplies time and schedules frames. Include the requested time and target
resolution when caching animated results. Touch the asset when its inputs
change independently of time.

## Ownership

- `register(id, value, release?)` installs ready data. Registering the same
  value under the same ID again is a no-op. Use `touch` after mutation.
- `lazy(id, loader, release?)` registers a fresh loader. Both registration
  methods replace an existing entry and release its previous owned value.
- Supply a synchronous release callback only for values owned exclusively
  by that entry. Each successful load must then return a separately owned
  value. Borrowed objects should omit the callback.
- `unload(id)` evicts lazy data while retaining the loader. It returns false
  for directly registered data. `remove(id)` forgets the entire entry.
  Retain IDs and recoverable sources while Undo, clipboard or other views
  can still reference them.
- `clear()` removes entries and leaves the store reusable. `dispose()`
  releases remaining entries and subscriptions and closes the store.
  Neither operation deletes files in persistent storage.
