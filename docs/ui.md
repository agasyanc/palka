# Native editor controls

The optional `palka/ui` module works independently of the scene, tools and camera.
For the scoped npm package replace `palka/` with `@agasyanc/palka/`.

## Create and mount

```js
import { Button, Toggle, Checkbox } from 'palka/ui'

const bar = document.querySelector('#controls')
const save = new Button({ label: 'Save', onClick: () => editor.save() })
const grid = new Toggle({
  label: 'Grid',
  pressed: editor.grid,
  onChange: visible => editor.setGrid(visible)
})
const snap = new Checkbox({
  label: 'Snap to points',
  checked: editor.snap,
  onChange: checked => editor.setSnap(checked)
})
bar.append(save.element, grid.element, snap.root)
```

New buttons use `type="button"`. Enter and Space activate buttons. Space toggles a focused
checkbox. Use the same name for both toggle states. Set `snap.indeterminate = true` to
display a mixed selection. The browser clears it on a user click. Setting `checked`,
`pressed`, `indeterminate` or `disabled` in code never calls the callbacks.

When selection depends on another object, pass `controlled: true` to Toggle.
The callback receives the requested state. Assign `control.pressed` from the actual
model after the request, including changes originating from shortcuts or history.

## Attach to existing markup

```html
<button type="button" id="undo" aria-label="Undo">
  <span aria-hidden="true">↶</span>
</button>
<label><input id="guides" type="checkbox"> Show guides</label>
```

```js
const undo = new Button({ element: document.querySelector('#undo'), onClick: () => editor.undo() })
const guides = new Checkbox({
  element: document.querySelector('#guides'),
  onChange: value => editor.setGuides(value)
})
// In disconnect or effect cleanup
undo.destroy()
guides.destroy()
```

Attach once per mount. Supply an accessible name in markup or pass a label to set
`aria-label`. Attachment preserves children, placement and button type. For attached
checkboxes `root` is the input itself. Use `element` for the native focus target.
`destroy()` releases listeners and is safe to repeat. It leaves the element, CSS classes,
attributes and native browser behavior intact. The host owns removal and external subscriptions.

## Optional styling

Load `dist/ui.css` with a stylesheet link or import `palka/ui.css` in a CSS build.
There is no global reset or runtime style injection. For Tailwind v4 declare the
layer order before imports so utilities can override the default appearance.

```css
@layer theme, base, palka, components, utilities;
@import "tailwindcss";
@import "palka/ui.css";

.inspector {
  --palka-control-height: 28px;
  --palka-gap: 4px;
  --palka-padding: 6px;
  --palka-radius: 4px;
  --palka-focus: #164acb;
}
```

Set `color-scheme: light dark` on a host to follow system colors. Custom themes can
override `--palka-surface`, `--palka-text`, `--palka-border`, `--palka-accent` and
`--palka-on-accent`. Check contrast and focus against the actual host background.
Use Tab, Shift+Tab, Enter and Space in the integrated editor. Verify that shortcuts
leave these keys to focused controls. Run `npm run build && npm run test:ui` with
Chrome installed for the keyboard and axe checks.

## Edit numbers without a DOM

Import `palka/number` directly for a framework field, a canvas drag or a keyboard shortcut.
Keep the original values for the duration of a gesture. Apply the latest operation once
to each original value. The editor owns the targets, rounding, units and undo transaction.

```js
import { NumberEdit, applyNumberChange } from 'palka/number'

const widths = [100, 200]
const edit = new NumberEdit({ value: 'mixed' })
edit.begin()
edit.preview('+1')
const change = edit.preview('+10')
if (change) {
  const next = widths.map(width => applyNumberChange(width, change))
  if (next.every(value => value !== null)) edit.commit() // [110, 210]
  else edit.cancel()
}
```

Use a number for one value, `null` for empty (relative operations start at zero),
and `'mixed'` for different values. `preview` and `step` begin automatically.
`step(delta)` accumulates increments. A relative change keeps mixed values mixed.
Use `edit.sync(value)` to refresh an idle field. It returns false while editing.
Keep draft text in the host, including incomplete expressions. A null preview
cannot be committed. Correct the draft or call `cancel()` to restore the baseline.

`parseNumberExpression` accepts a decimal, one binary operation such as `600/2`,
or a relative operation such as `+5`, `-=5`, `*2` or `/2`. A negative literal is
absolute by default. With `relativeMinusWhenMixed: true`, use `=-5` for an absolute
negative value on mixed targets. Pass a typed `NumberChange` to `preview` for a custom parser.

## Text, numbers and custom fields

Import `Input`, `NumberInput` and `Field` from `palka/ui`. Browser import maps
should map `palka/ui`, `palka/color` and `palka/number` to the corresponding built JS files.
The stylesheet remains optional.

```js
import { Input, NumberInput, Field } from 'palka/ui'
import { applyNumberChange } from 'palka/number'

const title = new Input({ label: 'Object name', value: 'Frame' })
const style = new Field(document.createElement('select'), { label: 'Style' })
const rectangle = { width: 120 }
let original
const width = new NumberInput({
  label: 'Width', prefix: 'W', unit: 'px', value: rectangle.width,
  description: 'Type a value or expression, or use the arrow keys.',
  scrub: true, step: 1, largeStep: 10, smallStep: 0.1,
  onBegin() { original = rectangle.width },
  onPreview(change) {
    const next = applyNumberChange(original, change)
    if (next !== null) rectangle.width = next
  },
  onCommit() { console.log('Record one change', original, rectangle.width) },
  onCancel() { rectangle.width = original }
})
document.body.append(title.root, style.root, width.root)
```

Mount `root` and focus `element`. A generated field has a native label. Set
`hideLabel: true` to use the label as the accessible name in a compact layout.
The prefix is decorative. Units and descriptions are linked to the input.
Set `width.field.error` to a message to mark the control invalid, or to `null`
to clear it. For custom controls, Field moves the supplied labelable element
inside its box. Your application still owns the control and its listeners.

For existing markup pass `{ element }` to Input or NumberInput. The element stays
in place and the host supplies the label. Use a text input for numeric expressions.
Pass an existing handle as `scrub` or use `scrub: true` with a generated prefix.

Focus alone does not begin a transaction. The first edit calls `onBegin` with
the initial text. Input previews strings. NumberInput previews a NumberChange and
a source (`text` or `step`). Shift selects the large step and Alt the small step.
Blur and Enter finish the edit. Invalid numbers, Escape, interrupted drags and
`destroy()` cancel it. A custom `commitExpression(text)` may return true to handle
a nonnumeric draft and finish the host transaction itself. Use `sync(value)` to
refresh from the model. A false return means the editor must resolve the pending
draft before replacing it. Dispose controls at unmount.

## Slider

Use a native range for one bounded numeric value. This example previews an effect
on an image and saves the setting only when the gesture ends.

```js
import { Slider } from 'palka/ui'

const image = document.querySelector('img')
const preview = px => { image.style.filter = `blur(${px}px)` }
const blur = new Slider({
  label: 'Blur', min: 0, max: 8, step: 0.5, value: 0,
  showValue: true, format: px => `${px} px`,
  onPreview: preview,
  onCommit: px => console.log('Save blur', px),
  onCancel: preview
})
document.querySelector('#controls').append(blur.root)
```

The browser handles arrows, Home, End and track clicks. A held key or a drag
produces one `onBegin(initial)`, previews and one commit on release. Blur also
commits. Escape during an edit, pointer cancellation, disabling or destroying the
control restores the initial value and calls `onCancel(initial)`. Restore any
external preview there. Use `sync(number)` for model updates. It returns false
during an edit and never fires callbacks.

`format` supplies the accessible value text and the optional visible readout.
For precise input, place a separately labelled NumberInput beside the slider.
For existing markup pass `{ element }` with a labelled range input. The host
keeps its layout and owns any readout. Call `destroy()` on unmount.

## Editing colors across a selection

Use `ColorInput` for a native picker with an optional text field and an opacity
percentage. Pass `hex: false, hideLabel: true` for a compact, named picker.
The host owns selection, linked palette entries and history.

```js
import { Color, applyColorChange } from 'palka/color'
import { ColorInput } from 'palka/ui'

let saved = [new Color('#f00'), new Color('#00f')]
const show = colors => colors.forEach((c, i) => {
  document.querySelectorAll('.shape')[i].style.background = c.toRgbaString()
})
const apply = change => saved.map(c => applyColorChange(c, change))
const fill = new ColorInput({
  label: 'Fill', value: saved[0], mixed: { rgb: true }, alpha: true,
  onPreview: change => show(apply(change)),
  onCommit: change => { saved = apply(change) },
  onCancel: () => show(saved)
})
show(saved)
document.querySelector('#controls').append(fill.root)
```

Changing opacity keeps the red and blue channels of each shape. RGB input
preserves each opacity. Four or eight hex digits and CSS RGB with explicit
alpha replace both. For your own UI use `parseColorChange(text)` and
`applyColorChange(initial, change)` without the DOM. An alpha change takes
a fraction from 0 to 1.

Use `sync(color, { rgb: true, alpha: false })` for a new mixed selection.
The color represents the first target. Derive every preview from each target's
original resolved color. A refresh during an edit returns false. Cancel before
switching targets. Enter or blur accepts valid text. Escape restores the draft's
starting value. Native picker dialogs control their own keys and may consume
Escape. The control handles Escape delivered to the page and treats a return
to the original value as cancellation. Call `destroy()` on unmount.

## Select

Use a native single-select field when the user chooses a value. The browser
provides keyboard navigation, type-ahead, form submission and the platform picker.

```js
import { Select } from 'palka/ui'

const axis = new Select({
  label: 'Slant axis',
  options: [
    { value: 'baseline', label: 'Baseline' },
    { label: 'Relative to selection', options: [
      { value: 'center', label: 'Center' },
      { value: 'top', label: 'Top', disabled: true }
    ] }
  ],
  value: 'center',
  onChange: value => console.log('Selected', value)
})
document.querySelector('#controls').append(axis.root)
```

- Use stable, unique string values. TypeScript users can narrow them with
  `new Select<'baseline' | 'center' | 'top'>(...)`.
- `setOptions(items)` updates the existing select in place. It keeps an enabled
  selected value through renames and reordering. If the choice disappears or
  becomes disabled, the placeholder or first enabled item is shown.
- `sync(value)` projects the model without emitting change. An unknown value
  clears the selection and returns false. Call it after updating options when
  the model is authoritative. Both methods leave focus with its current owner.
- For mixed selections pass `placeholder: 'Mixed', value: null`. A placeholder
  reserves the empty string. Omit it to use `''` as a selectable value.
- Use `hideLabel: true` for compact layouts. The accessible name remains on
  `element`. For server-rendered fields use `new Select({ element, onChange })`
  with a labelled native select. Omit options to keep the existing markup.
  In a framework let one owner manage the option nodes. Call `destroy()` on unmount.

## Popover

[Try the grid example](https://agasyanc.github.io/palka/#popover) · [Read the source](../examples/popover.js)

Use a popover for non-modal content such as an inspector or a palette.
Supply your own HTML, accessible name, actions and CSS. A group of buttons
uses normal Tab navigation. A menu with arrow navigation needs its own keyboard logic.

```js
import { Popover } from 'palka/ui'

const trigger = document.querySelector('#grid')
const content = document.createElement('div')
content.innerHTML = '<button type="button">Close grid settings</button>'
trigger.setAttribute('aria-expanded', 'false')
const panel = new Popover({
  content, placement: 'bottom-start', offset: 6, focus: 'first',
  onOpen: () => trigger.setAttribute('aria-expanded', 'true'),
  onClose: () => trigger.setAttribute('aria-expanded', 'false')
})
trigger.onclick = () => panel.toggle(trigger)
content.querySelector('button').onclick = () => panel.close()
// On unmount, remove the trigger handler and call panel.destroy().
```

- Pass an element, a point or a rectangle to `open()`. Use client coordinates
  in CSS pixels, independent of canvas resolution. For moving objects, pass
  a function returning a client rectangle and call `update()` after camera
  changes. Updates share one animation frame. Return `null` to dismiss.
- Detached content mounts in the trigger's dialog or the document body.
  Set `container` for coordinate anchors inside a dialog. For existing markup
  start with `hidden`. Native popovers use the browser top layer. The fixed
  positioning fallback can be clipped by an ancestor.
- Auto mode dismisses on Escape or an outside click. Use `mode: 'manual'`
  for persistent panels and provide a close button. Focus defaults to
  `'none'`. Choose `'first'`, a focusable element or a function returning one.
  Set `returnFocus` for a point anchor. An outside click keeps its own target.
- For custom rendering call `placePopover({ anchor, size, boundary, placement,
  padding, offset })` with rectangles in a common coordinate system and a
  size in width and height. It returns x, y, maxWidth, maxHeight and the
  chosen placement. Use top, bottom, left or right with optional -start or
  -end. The default is bottom-start with 8 pixels of padding and zero offset.
  Pass `rtl: true` for right-to-left inline alignment. In `Popover`, boundary
  is an element or a function returning a rectangle and defaults to the viewport.

## Command menus

[Try the shape editor](https://agasyanc.github.io/palka/#menus) · [Read the source](../examples/menus.js)

Use a menu to run a command. For choosing a value in a form use Select.
For a floating inspector with fields use Popover. The same commands can drive
a toolbar button, the canvas context menu and a custom trigger.

```js
import { Menu, MenuButton, ContextMenu } from 'palka/ui'

const options = {
  label: 'Edit',
  items: () => [
    { label: 'Undo', shortcut: 'Ctrl+Z', disabled: !history.canUndo,
      action: () => history.undo() },
    { divider: true },
    { label: 'Align', children: [
      { label: 'Left', action: () => editor.align('left') },
      { label: 'Right', action: () => editor.align('right') }
    ] }
  ],
  onError: error => editor.report(error)
}
const button = new MenuButton(document.querySelector('#edit'), options)
const context = new ContextMenu({ ...options, target: canvas })

// On unmount
function dispose() {
  button.destroy()
  context.destroy()
}
```

- Supply an array or a function. Each opening reads the latest state. An
  item with children opens another list. Disabled actions remain focusable
  and expose `aria-disabled`. Shortcuts are hints. Bind them in your editor.
- Use a native button for MenuButton. Enter, Space, click and Down open at
  the first command. Up starts at the last. For ContextMenu, supply a focusable
  target for right-click, Shift+F10 and the Context Menu key.
- If your editor already handles context events, omit `target`. Update your
  selection first, then call `context.openAt(event.clientX, event.clientY)`.
  Pass `returnFocus: canvas` and set `container` for a surface inside a dialog.
  For custom triggers use `new Menu(options)` and `menu.open(anchor)` with
  any Popover anchor. Call `update()` after the anchor moves.
- Up and Down wrap. Home and End jump. Type a prefix to find a command.
  Right opens a submenu and Left returns in LTR. The directions reverse
  in RTL. Escape closes one level. Tab leaves the menu. Enter and Space
  close the entire stack before running an action, so a new dialog can take focus.
- Use `close()` to dismiss and `destroy()` to release listeners when unmounting.
  In React, Vue and Stimulus create one instance when the element mounts
  and destroy it in the matching cleanup hook.
- Import the optional ui.css or supply `classes` with menu, item, disabled,
  shortcut and divider keys. Each supplied class string replaces the default
  for that part. Keep a visible focus indicator, including on disabled items.

## Toolbar

Use one named toolbar for a group of related commands. Use a separate label for each
group, such as “Drawing tools” and “Panels”. The toolbar owns focus. Your application
owns selection, tool activation and the actions behind each button.

```js
import { Toolbar, Button, Toggle } from 'palka/ui'

const bar = new Toolbar({ label: 'Drawing tools' })
const tools = ['Move', 'Pen', 'Brush']
const buttons = tools.map((label, index) => new Toggle({
  label,
  controlled: true,
  onChange() {
    buttons.forEach((button, i) => { button.pressed = i === index })
  }
}))
buttons.forEach(button => bar.add(button.element))
buttons[0].pressed = true
bar.separator()
const reset = new Button({ label: 'Reset', onClick: () => buttons[0].element.click() })
bar.add(reset.element)
document.body.append(bar.element)
```

For server-rendered or framework-owned markup, attach after mount. The children stay
where they are. React effects, Vue lifecycle hooks and Stimulus controllers can call
the returned cleanup function when the host unmounts.

```js
function attachCommands(element) {
  const toolbar = new Toolbar({ element, label: 'Actions', orientation: 'vertical' })
  return () => toolbar.destroy()
}
```

- Tab enters at the last focused command. Tab and Shift+Tab leave the group.
- Left/Right move in a horizontal bar, respecting RTL. Up/Down move in a vertical bar.
  Navigation wraps. Home and End reach the first and last available commands.
- Enter and Space use native button activation. Moving focus leaves the active tool alone.
- Buttons, links with href and checkboxes participate automatically. Mark a custom
  focusable command with `data-palka-item` and implement its keyboard activation.
  Use native `disabled` to skip unavailable commands. Keep text fields, sliders and
  other controls that need the same arrows in a separate group.
- The toolbar observes child changes and visibility attributes. Call `refresh()` after
  changes driven by external CSS, or to reconcile new DOM synchronously.
- Global editor shortcuts should respect `event.defaultPrevented` and leave navigation
  inside the toolbar to the user. The host chooses where Escape returns focus.

Call `bar.destroy()` to restore managed attributes and release listeners. Destroy
independently owned controls separately. The optional `palka/ui.css` styles the group
and separators. Applications supplying their own CSS should keep keyboard focus
visibly distinct from the pressed state.

## Panels, dialogs and tabs

The three controls work independently. This example mounts a non-modal inspector,
keeps an editable field alive across tab switches and opens a native modal from
the second tab. The [import map](view.md#import-map) lets a browser resolve
`palka/ui`. Use the optional `ui.css` theme or style the elements yourself.

```js
import { Button, Panel, Tabs, Dialog } from 'palka/ui'

const trigger = new Button({ label: 'Inspector' })
const inspector = new Panel({ title: 'Inspector', trigger: trigger.element })
const tabs = new Tabs({ label: 'Inspector sections' })
const fill = tabs.add({ id: 'fill', label: 'Fill' })
const stroke = tabs.add({ id: 'stroke', label: 'Stroke' })
const color = document.createElement('input')
color.type = 'color'
color.setAttribute('aria-label', 'Fill color')
fill.panel.append(color)

const help = new Dialog({ title: 'Stroke width' })
help.body.textContent = 'Widths use document units, independent of zoom.'
const explain = new Button({ label: 'About widths', onClick: () => help.open() })
stroke.panel.append(explain.element)
inspector.body.append(tabs.element)
document.body.append(trigger.element, inspector.element)

function unmount() {
  help.destroy()
  explain.destroy()
  tabs.destroy()
  inspector.destroy()
  trigger.destroy()
  trigger.element.remove()
}
```

### Ownership and focus

- **Panel** links an optional trigger with `aria-controls` and `aria-expanded`.
  Hiding the panel returns focus to the trigger only if focus was inside.
  Set `visible: false` to start collapsed. To use [PanelLayout](layout.md),
  pass `onRequestVisible: visible => setPanelVisibility(visible)` and assign
  `inspector.visible = state.visible` when projecting layout state. The setter
  never requests a second change. The host chooses bounds and drag handles.
- **Dialog** uses `showModal()` for focus containment and native focus return.
  Set `autofocus` on the intended initial field before opening. Use
  `backdropClose: false` to ignore outside presses. With `closable: false`,
  provide a completion action that calls `close()`. Escape and outside presses
  are disabled by default in that mode. Use `closeLabel` to localize the close
  button on either a dialog or a panel. A dialog mounted by `open(parent)`
  detaches on close. A dialog already in the document stays mounted.
- **Tabs** selects the first enabled entry and calls `onChange(id)` on selection
  changes, including initial selection. Supply an existing content element with
  `add({ id, label, panel })` or populate the returned `panel`. Logical IDs are
  local to the list. Keep any supplied DOM IDs unique across the document.
  Use `select(id)` to switch and `remove(id)` to discard a page. Removing the
  last enabled entry reports `null`.
- **Keyboard** uses Left and Right for horizontal lists (including RTL), Up and
  Down for `orientation: 'vertical'`, and Home and End for the first and last
  enabled tabs. With `activation: 'manual'`, arrows move focus and Space or
  Enter selects. Tab leaves the list for the visible page.
- **Lifecycle** belongs to the host. Call `destroy()` on unmount or Stimulus
  disconnect. Each shell removes its root and listeners. Dispose any child
  controls or framework mounts separately.

## Tooltip

Attach a short text hint to an existing focusable element. Give an icon button
an accessible name even when hints are turned off. The hint supplies an
additional description, and leaves other `aria-describedby` references intact.

```js
import { Tooltip } from 'palka/ui'

const trigger = document.createElement('button')
trigger.type = 'button'
trigger.textContent = 'Pen'
trigger.setAttribute('aria-keyshortcuts', 'P')
document.body.append(trigger)

const hint = new Tooltip({
  trigger,
  text: 'Draw a path',
  shortcut: 'P',
  placement: 'right',
  delay: 500
})

function setReadOnly(readOnly) {
  hint.update(readOnly ? 'Editing requires write access' : 'Draw a path',
    readOnly ? undefined : 'P')
}

// When the host unmounts
function unmount() {
  hint.destroy()
  trigger.remove()
}
```

- Keyboard focus shows the hint immediately. Escape dismisses it without
  moving focus, including inside a modal dialog. A second Escape can then
  dismiss the dialog. Pointer users can move onto the hint to read it.
- `delay` applies to the first hover in milliseconds. Moving directly to
  another trigger replaces the visible hint immediately. Touch does not
  simulate hover. Keep essential instructions available without hovering.
- `shortcut` formats a key in the hint. Register the actual command in the
  application, for example with [Shortcuts](keyboard.md).
- `open()`, `close()` and `isOpen` support explicit control. `destroy()`
  releases timers and listeners and restores the trigger's original title.
- The optional stylesheet exposes `--palka-tooltip-bg` and
  `--palka-tooltip-text`. For links, form fields or actions use a
  [Popover](#popover) with appropriate focus handling.

## Toast and ToastRegion

Use a standalone `Toast` for one message in a known container. Mount inside the
active modal when an action there fails. A modal makes the rest of the page
inert. Text is plain text, so no HTML interpolation is needed.

```js
import { Dialog, Toast } from 'palka/ui'

const review = new Dialog({ title: 'Review drafts' })
review.open()
const failure = new Toast({
  message: 'Your draft is still on this device.',
  type: 'error',
  duration: 0,
  actions: [{ label: 'Close review', onClick: () => review.close() }]
})
failure.mount(review.body)
review.element.addEventListener('close', () => failure.destroy(), { once: true })
```

For multiple messages, connect one region to a [Notifications store](notifications.md).
Mount the region in a connected parent before publishing. The same store works with
a custom renderer. The optional stylesheet positions the region.

```js
import { Notifications } from 'palka/notifications'
import { ToastRegion } from 'palka/ui'

const notices = new Notifications()
const region = new ToastRegion({
  notifications: notices,
  label: 'Document notifications',
  closeLabel: 'Dismiss message',
  placement: 'bottom-right',
  limit: 3
})
region.mount(document.body)

const id = notices.info('Exporting…', { duration: 0 })
notices.success('Export complete', {
  id, duration: 0, actions: [{ label: 'View exports', href: '/exports' }]
})

// Release listeners and timers when the host unmounts.
function unmount() {
  region.destroy()
}
```

- **Queue.** Placement accepts `top-left`, `top-right`, `bottom-left` and
  `bottom-right`. The optional positive `limit` displays the oldest entries
  first. Queued entries keep their full duration. Use the unlimited default
  when several persistent actions must all be reachable.
- **Timing.** The default is 6000 ms. Zero keeps a message visible. Hover,
  keyboard focus inside the toast and a hidden document pause the clock.
  Updating the message restarts its duration. Unrelated notices keep their
  remaining time.
- **Accessibility.** The message uses `status` for ordinary updates and
  `alert` for errors. Reserve errors for urgent failures. Native action
  buttons, links and the close button are outside the live text. New messages
  leave focus alone. Supply translated labels to match the editor.
- **Actions.** Choose a callback or a trusted HTTP, HTTPS or mail link.
  An action can keep the message open during a retry. Dismiss its ID after
  success. A standalone toast exposes `update(patch)` and `close()`.
- **Cleanup.** Closing a standalone toast calls its optional `onClose` once.
  Destroying a toast or a region releases its resources without acknowledging
  messages or changing document state. Clear the store separately if needed.

## Resizable controls

Use a controlled separator from `palka/ui`. The host supplies integer dimensions and
updates the committed value in onCommit. The preview callback runs on construction,
render, drag and rollback. Call render() after external changes. Use cancel() before
hiding the handle and destroy() before removing it.

```js
import { Splitter } from 'palka/ui'

let width = 300
const split = new Splitter({
  label: 'Inspector width', orientation: 'vertical',
  min: 180, max: () => Math.max(180, window.innerWidth / 2 | 0),
  value: () => width, scale: () => -1, step: 4,
  format: n => n + ' px',
  onPreview: n => { inspector.style.width = n + 'px' },
  onCommit: n => { width = n }
})
inspector.before(split.element)
```

Scale is signed units per pixel. Use a horizontal separator and a scale of
100 divided by container height for percentages. Arrow keys move the handle,
Shift multiplies the step by five, Home and End reach the limits. Escape,
pointer cancellation, window blur and resize restore the model value.

For custom handles, call `pointerDrag(handle, down, {move, commit, cancel})`
from `palka/dom` on pointerdown. Commit receives the final pointerup event,
which may arrive without a last move. The default waits for a queued release
after capture loss. Choose `lostCapture: 'cancel'` to roll back immediately.
Call the returned disposer to stop listening without invoking a callback.

Use `dockHeight(top, bottom, left, right, overlays, gap)` from `palka/layout`
for equal side panels. Each overlay has a screen rect with left, top, width
and height. Mark central overlays with central set to true to ignore them
when they fit between the inner dock edges.

Add `.palka-compact` to a container for 14px type and 28px control heights.
Add `.palka-overlay` to an overlay row to let clicks between its immediate
children reach the canvas. Separators are passive unless styled otherwise.

Pass `format: n => n.toFixed(2)` to NumberInput to round the displayed text.
Editing uses the original value until the user enters a replacement.
`camera.reveal(worldBounds, screenArea, {padding: 24})` pans only on reaching
an edge and tracks the center along axes where the object cannot fit.
