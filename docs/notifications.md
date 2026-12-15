# Notifications

Use one `Notifications` instance per editor, or share one across documents for
application-wide messages. It runs in Node, workers and browsers. The host
chooses how and when to display messages.

The development build exposes `palka/notifications`. For a browser import map
include both `palka/notifications` and `palka/events`, pointing to the matching
`dist/notifications.js` and `dist/events.js`. For a scoped package build use
`@agasyanc/palka/notifications`.

## Follow a connection

Run this example after building Palka from the repository root with
`node --input-type=module` or paste it into a browser module with the import map.

```js
import { Notifications } from 'palka/notifications'

const notices = new Notifications()
const render = () => console.table(notices.items)
const stop = notices.watch('change', render)
render()

const id = notices.warning('Offline', {
  id: 'connection',
  duration: 0,
  actions: [{ label: 'Retry', onClick: () => console.log('Retry requested') }]
})

// After reconnecting, remove the old action and keep the same position.
notices.success('Connected', { id, duration: 3000 })
notices.dismiss(id)
stop()
```

## Show, replace or update

| Operation | Behavior |
| --- | --- |
| `info`, `success`, `warning`, `error` | Accept a message and optional settings. Return the string ID. |
| `show(message, { type, id, duration, actions })` | Defaults to info, a generated ID, 6000 ms and no actions. Reusing an ID replaces all fields in place. |
| `update(id, patch)` | Keeps omitted fields. Pass `actions: []` to remove actions. Returns false for a missing ID or identical content. |
| `get(id)`, `items` | Read one entry or an immutable array in insertion order. Unchanged entries keep their identity. |
| `dismiss(id)`, `clear()` | Remove one or all. Missing entries cause no change event. |
| `dismiss(item)` | Remove only that exact version. Safe for delayed dismissals. |

Separate calls without IDs create separate messages, even with identical text.
Use a stable ID for one ongoing operation. Use separate IDs for concurrent
operations. A patch arriving after dismissal cannot bring the message back.

## Presenters and actions

See [Toast and ToastRegion](ui.md#toast-and-toastregion) for a ready-to-use
browser presenter with keyboard actions and paused timers.

Read `items` on mount and subscribe to `change` for subsequent updates. Call the
returned function on unmount. Wrap related mutations in `notices.batch(() => …)`
to refresh once. A renderer can compare item identities to keep unrelated
messages, focus and timeouts intact.

The presenter owns the clock. Start counting only when a message is shown,
pause while the user is interacting with it and cancel timers on unmount.
A duration of zero means persistent. Capture the displayed item when scheduling
a timeout so that a late callback cannot remove a newer message.

```js
function scheduleDismissal(notices, item) {
  if (item.duration === 0) return () => {}
  const timer = setTimeout(() => notices.dismiss(item), item.duration)
  return () => clearTimeout(timer)
}
```

Each action has a plain text `label` and either an `onClick` callback or a
trusted `href`. The presenter decides how to render and invoke it. Actions
never run during publication or updates. Keep important recovery actions
available with `duration: 0`. Keep drafts and retry state in the document or
service so dismissing a message cannot discard work.
