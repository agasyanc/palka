# Workspace layout

`palka/layout` has no runtime dependencies. Use either export independently.
For a scoped npm install import from `@agasyanc/palka/layout`. For a browser
import map point `palka/layout` at the built `dist/layout.js` file.

## Route panel commands

Create one registry per editor. A panel exposes its current visibility and
a toggle operation. Its implementation can use a DOM element, an application
store or a framework component. Keep the state in one place.

```js
import { PanelRegistry } from 'palka/layout'

const panels = new PanelRegistry()
const layers = document.querySelector('#layers')
const release = panels.register('layers', {
  get visible() { return !layers.hidden },
  toggle() { layers.hidden = !layers.hidden }
})

panels.show('layers')
panels.hide('layers')
panels.toggle('layers')
release() // Disconnect when the plugin unmounts.
```

`show` and `hide` read the current value and only toggle when needed. Update
the underlying state synchronously even if the view renders later. A reactive
adapter can read a store getter and dispatch a synchronous store action.
In Stimulus register on connect and call the returned function on disconnect.

`get(name)` returns the original handle or undefined. Commands for unknown
names do nothing. Registering the same name replaces its mapping. A previous
release function cannot remove the replacement. Call `clear()` on editor
teardown. Components remain owned by the host.

## Fit a scene between panels

For a drawing editor reserve space for the layers column. An animation editor
can reserve the bottom strip for a timeline too. Leave floating palettes and
hidden panels out of the list.

```js
import { availableArea } from 'palka/layout'

const frame = { left: 0, top: 0, width: 1200, height: 800 }
const area = availableArea(frame, [
  { edge: 'left', rect: { left: 12, top: 48, width: 268, height: 500 } },
  { edge: 'bottom', rect: { left: 0, top: 620, width: 1200, height: 180 } }
])
// { left: 280, top: 0, width: 920, height: 620 }
```

Supply all rectangles in the same coordinate system. DOMRect values from
`getBoundingClientRect()` work directly. Each intersecting rectangle reserves
a strip from its named edge through its far side, including any gap.
Overlapping strips use the largest inset on each side. Empty or fully
offscreen rectangles reserve nothing. If opposing sides overlap, the
remaining size on that axis is zero. Choose a minimum usable size and
fallback in your editor.

To use client coordinates with [Viewport](view.md), subtract the canvas
origin before calling fit. Use logical pixels even for high-DPI displays.

```js
import { Rectangle } from 'palka/geometry'

const origin = canvas.getBoundingClientRect()
if (area.width > 0 && area.height > 0) {
  const local = new Rectangle(area.left - origin.left, area.top - origin.top,
    area.width, area.height)
  viewport.fit(sceneBounds, { area: local, padding: 16 })
}
```
