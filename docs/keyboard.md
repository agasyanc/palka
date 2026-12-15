# Keyboard shortcuts

Use one keymap per editor. The keymap works without a browser. The optional
DOM adapter routes keyboard events and leaves text insertion to the input.

## A canvas and a text input

Install `@agasyanc/palka`. With an import map, use `palka/shortcuts` and
`palka/dom` mapped to the matching files under dist. Also map `palka/input` and `palka/events`.

```js
import { Shortcuts } from '@agasyanc/palka/shortcuts'
import { DomKeyboard } from '@agasyanc/palka/dom'

export function mount(root, textarea, editor) {
  const keys = new Shortcuts(editor.mac ? 'meta' : 'ctrl')
  keys.bind('canvas', {
    V: () => editor.selectTool('move'),
    'Mod+D': () => editor.duplicate()
  })
  keys.register('Mod+Z', {
    scope: 'document',
    when: () => editor.canUndo,
    run: () => editor.undo()
  })
  keys.hold('Space', {
    scope: 'canvas',
    start: () => editor.tools.temporary('hand')
  })

  const keyboard = new DomKeyboard(root, {
    textInput: textarea,
    keydown(event, focus) {
      if (focus === 'field' || focus === 'control') return
      const scopes = focus === 'text' ? ['document'] : ['canvas', 'document']
      if (keys.keydown(event, scopes)) event.preventDefault()
    },
    release: event => keys.keyup(event),
    cancel: () => keys.cancel()
  })
  keyboard.attach()
  return () => { keyboard.destroy(); keys.destroy() }
}
```

Mount the root around a focusable surface. Give the surface an accessible name,
keep Tab available for leaving it and expose equivalent commands in the UI.
For multiple editors, use separate roots. Use a window root only when the
application owns global shortcuts. Pass an AbortSignal to attach for teardown.
Call the returned cleanup in a React effect, a Vue unmount hook or Stimulus disconnect.

## Registration and routing

- Scopes are application strings. Pass them in priority order. A false guard
  or a callback returning false falls through to the next scope. Prevent the
  browser default only for a handled key.
- Single letters and digits mean physical codes, so V and KeyV are identical.
  Use `key:м` for a literal character. Physical matches win within a scope.
  Modifiers are Shift, Alt, Ctrl, Meta and Mod. The default Mod accepts Ctrl,
  Meta or both. Pass ctrl or meta to require a specific platform modifier.
- A duplicate binding within one scope throws. Register, bind and hold return
  disposers. Dispose the old registration before installing a replacement.
- Repeats are consumed without rerunning the action unless repeat is true.
  Use repeat for nudges. A hold returns a release callback. Keyup releases
  the physical key even after focus or modifiers change. Blur and disposal
  release outstanding holds. Use cancel when abandoning an interaction.
- The adapter skips prevented, composing, dead-key and AltGraph presses.
  Pass a [TextInput](text-input.md) instance or its textarea to `textInput`. The dedicated textarea gets one keyboard route. Insert text from input
  and composition events. Keep clipboard and document history in the host.
  Ordinary fields retain native editing when you omit document scopes.
