# Clipboard

[Palka](../README.md) · [Editing and history](editing.md) · [Text input](text-input.md)

Use one `Clipboard` per editor. Share a `ClipboardData` instance when two editors
should exchange a selection. The module runs in Node, workers and browsers.
It keeps the last copy in memory and never reads the operating system clipboard,
touches the DOM or changes a document.

- [Copy a label](#copy-a-label)
- [Lazy formats](#lazy-formats)
- [Choose a format](#choose-a-format)
- [Integrate with an editor](#integrate-with-an-editor)
- [Browser clipboard](#browser-clipboard)
- [System read and write](#system-read-and-write)

## Copy a label

Run this example with `node --input-type=module` from a built checkout.
For a scoped package build import from `@agasyanc/palka/clipboard`. A browser
import map needs only `"palka/clipboard": "/palka/clipboard.js"` pointing to
the built entry.

```js
import { Clipboard, ClipboardCodec, ClipboardData } from 'palka/clipboard'

class LabelCodec extends ClipboardCodec {
  type = 'application/vnd.example.label+json'

  encode(label) {
    return JSON.stringify({ version: 1, title: label.title, x: label.x })
  }

  decode(raw) {
    if (typeof raw !== 'string') return null
    const label = JSON.parse(raw)
    if (label?.version !== 1 || typeof label.title !== 'string' || !Number.isFinite(label.x)) {
      throw new Error('Invalid label')
    }
    return { title: label.title, x: label.x }
  }
}

class TextCodec extends ClipboardCodec {
  type = 'text/plain'
  encode(label) { return label.title }
  decode(raw) { return typeof raw === 'string' ? { title: raw, x: 0 } : null }
}

const clipboard = new Clipboard()
const unregister = clipboard.register(new LabelCodec())
clipboard.register(new TextCodec())

const label = { title: 'North', x: 42 }
const copy = clipboard.copy(label)
label.title = 'South'
console.log(await copy.get('text/plain')) // North
console.log(await clipboard.read()) // original label at x = 42

const external = new ClipboardData().set('text/plain', 'West')
const result = await clipboard.read(external, { formats: ['text/plain'] })
if (result.status === 'ok') console.log(result.value) // West at x = 0

unregister()
clipboard.clear()
```

## Lazy formats

`clipboard.encode(value, context)` captures a snapshot without updating memory.
`copy(value, context)` also remembers the returned data. By default the snapshot
uses `structuredClone`. For class instances supply a synchronous snapshot function
such as `new Clipboard(nodes => nodes.map(node => node.copy()))`. An immutable
editor can use `new Clipboard(value => value)`. Keep mutable selection state in
the snapshot. The optional context is passed by reference to codecs, so use it
for stable services or immutable options.

A codec can implement either direction or both. Register one codec per format.
Replacement keeps the original priority. Calling an old unregister function
cannot remove a replacement. Existing copies retain their original encoders.

You can also build a packet directly when another source already owns the data.

```js
const packet = new ClipboardData()
  .set('text/plain', 'North')
  .set('image/png', async () => renderPng(snapshot))

const bytes = await packet.get('image/png')
```

Representations are strings, Uint8Array values or ArrayBuffers. In the example
the host supplies `snapshot` and `renderPng`. The latter returns bytes. Treat
binary values as read-only. Direct `set` stores references without copying.
`types` and `has(type)` describe offered formats without executing producers.
Use `getText(type)` to inspect a directly supplied string synchronously, including empty text. It returns undefined for lazy or binary entries. The first `get` starts generation. Concurrent requests share the same promise,
including a rejection. Replace the entry with `set` to retry. An absent format
or a producer returning `null` yields `null`. An empty string is valid.

## Choose a format

`read(data, { formats, context })` tries only the listed formats in order.
Omit `formats` to use registration order. Identifiers are trimmed and lowercased.
Use an explicit list for a text field or timeline. A decoder returning `null`
declines that representation and allows the next candidate. Throwing stops
the operation. Decoders must validate untrusted input before returning a value.

| Status | Meaning |
| --- | --- |
| `ok` | Use `type` and the decoded `value` to prepare an editor command. |
| `unsupported` | No requested representation with a decoder was available. |
| `invalid` | A decoder threw, or every attempted decoder declined. Inspect `type` and optional `error`. |
| `unavailable` | A producer failed. Inspect `type` and `error` before retrying. |

`read()` explicitly uses the last in-memory copy. Passing a packet, even an empty
one, never falls back to stored objects. Clearing memory leaves exported packets
and registrations intact.

## Integrate with an editor

Use `Clipboard<Fragment, Context>` and `ClipboardCodec<Fragment, Context>` for a
typed document fragment. An illustration app can offer editable shapes and an
SVG string. A timeline can register a decoder for keyframes and accept only that
format in a track. A raster editor can offer a lazy PNG alongside editable layers.

The host owns the paste target, permissions, format conversion and history.
After an asynchronous read, verify the destination is still valid, then apply
one undoable command. For Cut, confirm a successful transfer before deleting
the original selection.

## Studio example

[Copy selected objects between Studio boards](serialization.md#studio-clipboard)
shows how the focused canvas accepts native clipboard events and imports
a partial document, including nested groups, shared styles and image resources.

## Browser clipboard

`palka/dom-clipboard` is an optional browser adapter. A scoped build exposes
`@agasyanc/palka/dom-clipboard`. With a browser import map, map these entries
to the corresponding files in `dist`. The last entry is only used for the
[hidden textarea example](text-input.md).

```json
{
  "imports": {
    "palka/dom-clipboard": "/palka/dom-clipboard.js",
    "palka/clipboard": "/palka/clipboard.js",
    "palka/dom": "/palka/dom.js",
    "palka/input": "/palka/input.js",
    "palka/events": "/palka/events.js",
    "palka/text-input": "/palka/text-input.js"
  }
}
```

Give each editor a focusable surface such as `<canvas tabindex="0"></canvas>`.
Focus it on activation, and focus the dedicated textarea when editing text.
The adapter never moves focus. Events must reach the surface or the dedicated
textarea. There is no global listener on the page.

This example expects a host with a canvas, a text input and an undoable
`insertText` operation. It captures the paste target before decoding.

```js
import { DomClipboard } from 'palka/dom-clipboard'

function bindClipboard(editor, signal) {
  const bridge = new DomClipboard(editor.canvas, {
    textInput: editor.textInput,
    copy(out, focus) {
      const text = editor.selectedText(focus)
      if (!text) return false
      out.setData('text/plain', text)
      return true
    },
    paste(data, focus) {
      if (!data.has('text/plain')) return false
      const target = editor.pasteTarget(focus)
      if (!target) return false
      data.get('text/plain').then(text => {
        if (!signal.aborted && target.isCurrent() && typeof text === 'string') {
          editor.insertText(target, text)
        }
      }).catch(error => editor.report(error))
      return true
    }
  })
  bridge.attach(signal)
  return bridge
}
```

- `copy(transfer, focus, event)` and `cut(transfer, focus, event)` receive the
  browser's writable DataTransfer. Write strings synchronously with `setData`.
- `paste(data, focus, event)` receives a Palka ClipboardData. The adapter captures
  strings and file references before the event ends. File contents are read on
  demand. The first file of each type wins. For all files or filenames, inspect
  `event.clipboardData.files` during the callback.
- Return `true` synchronously to prevent the browser default. Return `false` or
  omit a handler to keep native behavior. Never make these callbacks async.
  Already canceled and noncancelable events are ignored.
- Focus is `surface` or `text`. Supply a Palka TextInput or its dedicated textarea,
  even outside the root. During IME composition the adapter leaves this field
  alone. Ordinary inputs, editable content and controls keep their own events.
- Nested editors own their events even if they return `false`. Each root and
  dedicated textarea can belong to one attached adapter at a time.
- Abort the owner signal on unmount or call `bridge.destroy()`. Reattachment
  accepts a fresh signal. The host owns any work it has already started.

## System read and write

Use these standalone methods for explicit menu actions and buttons. They use
the current browser's [async Clipboard API](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard).
Call them directly from a user gesture in a secure context. Handle rejection
in the editor and keep the original selection on failed Cut.

```js
import { ClipboardData } from 'palka/clipboard'
import { DomClipboard } from 'palka/dom-clipboard'

async function copyPicture(snapshot, renderPng) {
  const data = new ClipboardData()
    .set('text/plain', snapshot.title)
    .set('image/png', () => renderPng(snapshot))
  await DomClipboard.write(data)
}

async function readLabel() {
  const data = await DomClipboard.read()
  return data.get('text/plain')
}
```

`write` starts a single multi-format write with promised blobs. The browser
chooses supported types through `ClipboardItem.supports`. Without that method,
the adapter offers plain text, HTML and PNG. Offer only formats you can produce.
A rejected producer or a null value in an offered format can fail the write.
The text-only path uses `writeText` when rich writes are unavailable. A failed
write is never retried automatically. Use a confirmed write and revalidate
the original target before running a destructive command.

`read` exposes the first item and defers `getType` until each format is requested.
It uses `readText` if rich reads are unavailable. Text, SVG and JSON decode to
strings. Other blobs decode to ArrayBuffers. A denied read rejects without
substituting any in-memory copy. Treat external content as untrusted and
validate it in a codec before creating editor objects.
