# Editor sessions

An editor session owns a set of bindings. You choose the context. Two views
can share one document and history while each has its own tools and subscriptions.
No renderer, UI framework or global editor instance is required.

## Attach and detach

```ts
import { EditorSession, type Extension } from '@agasyanc/palka/session'

type View = { surface: HTMLElement, zoomIn(): void }

const doubleClickZoom: Extension<View> = (view, signal) => {
  view.surface.addEventListener('dblclick', () => view.zoomIn(), { signal })
}

export function mount(view: View) {
  const session = new EditorSession(view)
  const disableZoom = session.use(doubleClickZoom)
  return { disableZoom, destroy: () => session.dispose() }
}
```

With a browser import map, pin only `palka/session` to `dist/session.js`.
Call `mount(view)` once per view. Call `destroy()` on removal, in Stimulus
`disconnect()`, or in effect cleanup. Create a fresh session on remount.

## Subscriptions and ownership

```js
// A watcher returns an unsubscribe function. The session keeps it for you.
const remove = session.use(({ scene, redraw }) => scene.watch('update', redraw))
remove() // optional early removal
```

- Setup runs synchronously. Each call to `use` creates an independent binding.
  Start async work from setup with the supplied signal and check it before applying results.
- Removal aborts the binding signal and calls its optional cleanup once.
  If setup throws, the signal is aborted. Release any resources without signal support
  yourself before throwing.
- Disposal aborts `session.signal`, then removes bindings in reverse installation
  order. All cleanups run before the first cleanup error is rethrown.
- Disposing twice is safe. Adding a binding after disposal throws.
  The caller owns the context and decides when to release shared resources.
