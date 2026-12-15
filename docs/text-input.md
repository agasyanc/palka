# Text input for a drawing surface

A canvas, SVG scene or WebGL view can use a focusable textarea to receive
native text input. Keep the document, selection, styling and caret in the
editor. The field only buffers text until the browser commits it.

## Connect a text tool

Import from `@agasyanc/palka/text-input` with npm. With an import map, map
`palka/text-input` to `./dist/text-input.js`. This module has no other imports.

```js
import { TextInput } from '@agasyanc/palka/text-input'

export function connectText(host, editor) {
  const input = new TextInput({
    label: 'Edit board label',
    onText: text => editor.insert(text),
    onEdit: action => editor.edit(action),
    onCompositionUpdate: draft => editor.preview(draft),
    onCompositionEnd: () => editor.preview('')
  })
  input.attach(host)
  return {
    input,
    start() {
      input.position(editor.caret.x, editor.caret.y)
      input.focus()
    },
    render() {
      if (input.focused) input.position(editor.caret.x, editor.caret.y)
    },
    stop() { input.blur() },
    destroy() { input.destroy() }
  }
}
```

- Give the host a positioning context such as `position: relative`. Project
  the caret through the camera into host-local CSS pixels. Do not multiply by
  devicePixelRatio. Repeat after pan, zoom, layout changes and caret movement.
- Start from a user gesture for mobile keyboards. Keep focus in property fields
  while rendering. Call `reset()` before switching text targets during a
  composition. Blur also discards uncommitted input.
- Insert the whole string in `onText` as one undoable edit. This also handles
  ordinary text pasted into the textarea. A custom paste handler that performs
  the edit itself must prevent the browser default.
- `onCompositionStart`, `onCompositionUpdate` and `onCompositionEnd` are optional
  preview hooks. An empty end result means cancellation. Do not insert again
  from compositionend or keydown.
- `onEdit` handles cancelable beforeinput requests for deleteContentBackward,
  deleteContentForward, insertLineBreak, insertParagraph, historyUndo and
  historyRedo. Return true only for handled requests. Prevent the original
  keydown when handling a physical key directly. Keyboard and browser support
  for beforeinput on an empty field varies.
- Pass the instance to [DomKeyboard](keyboard.md) as `textInput` to share
  composition state. Register document commands separately from field editing.

## Using an existing textarea

Pass `element` to use a dedicated empty textarea mounted by React, Vue,
Stimulus or another host. The host owns its style, accessible name, tab order
and placement. Leave its value uncontrolled. The buffer reads and clears it.
`destroy()` releases listeners and restores the original left and top values.
It removes only elements created by TextInput. Provide an accessible text
editing view when users need to read the entire document with a screen reader.
