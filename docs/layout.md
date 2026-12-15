# Workspace layout

Use `PanelLayout` to own panel state or [PanelRegistry](#route-panel-commands)
to route commands to components that already manage their own state. Both
work without a DOM. Use one instance per editor. The following examples
use the development build. For a scoped npm install replace the `palka/`
prefix with `@agasyanc/palka/` once the build is released.

For browser import maps include all three modules.

```html
<script type="importmap">
{
  "imports": {
    "palka/layout": "./dist/layout.js",
    "palka/events": "./dist/events.js",
    "palka/geometry": "./dist/geometry.js"
  }
}
</script>
```

## Place a panel

```js
import { resolvePlacement } from 'palka/layout'

const bounds = { left: 0, top: 0, width: 1440, height: 900 }
const inspector = {
  placement: { right: 12, top: 100, bottom: 50, width: 300 },
  minWidth: 260
}
const rect = resolvePlacement({ bounds, ...inspector })
// Rectangle at (1128, 100), 300 wide and 750 tall
```

Numbers use the same units as bounds. Percentages such as `'25%'` use the
full container dimension on that axis. Use logical pixels for DOM content.
Choose one rule for each axis.

| Horizontal | Vertical | Result |
| --- | --- | --- |
| left + width | top + height | Fixed start |
| right + width | bottom + height | Fixed end |
| left + right | top + bottom | Stretch between edges |
| centerX + width | centerY + height | Center plus a signed offset |

The returned Rectangle includes the container origin. The container takes
priority over minWidth, minHeight, maxWidth and maxHeight. When clamping a
stretched dimension, the start edge wins. Invalid combinations throw.

## Manage a workspace

Continue with the bounds and inspector above.

```js
import { PanelLayout } from 'palka/layout'

const layout = new PanelLayout(bounds)
const properties = layout.register('properties', inspector)
const timeline = layout.register('timeline', {
  placement: { left: 0, right: 0, bottom: 0, height: '25%' },
  visible: false
})

timeline.show()
properties.bringToFront()
console.log(layout.order) // ['timeline', 'properties']
layout.resize({ left: 0, top: 0, width: 220, height: 600 })
console.log(layout.get('properties').rect.width) // 220
layout.resize(bounds)
console.log(layout.get('properties').rect.width) // 300
```

- For responsive breakpoints or combined offsets, pass changed defaults to
  `layout.resize(bounds, { settings: { centerX: 40, top: bounds.height * 0.12 + 40, width: 320, height: '55%' } })`.
  This updates mounted definitions in one resize event. Explicit placements
  stay in effect until reset. Unknown panel IDs are ignored.
- A panel defaults to visible. Use stable IDs across locales. Duplicate active
  IDs throw. You can register before measuring and call `resize(bounds)` later.
- `order` runs from back to front and includes hidden registered panels.
  Hiding preserves the slot. Opening a hidden panel raises it. Use
  `bringToFront(id)` for a visible one. Apply the index to only the matching
  element or use it for drawing. Keyboard focus belongs to the host.
- `layout.show(id)`, `hide(id)`, `toggle(id)` and `visible(id)` allow shortcuts
  to work directly. A handle can also be registered in a separate PanelRegistry.
- Keep drag previews in the view. Commit the result of [moveRect or resizeRect](data.md#moving-and-resizing-rectangles)
  with `layout.setRect(id, rect)`. It stores offsets relative to the container.
  Committing an unchanged box preserves the current anchors. For responsive
  edits use `setPlacement(id, placement)` with explicit edges or percentages.
- `layout.get(id)` returns a frozen state with rect, visible and order, or
  undefined for an unmounted panel. Its reference stays stable until a value
  changes. Frameworks can subscribe with `layout.watch('change', notify)`
  and read the state in their own renderer.

## Save and restore

```js
const stop = layout.watch('change', ({ reason, ids, persist }) => {
  // Update only changed views. An empty list can accompany a preference change.
  for (const id of ids) console.log(reason, id, layout.get(id))
  if (persist) saveWorkspace(layout.snapshot()) // supplied by the app
})

const saved = JSON.stringify(layout.snapshot())
timeline.release() // unload a plugin
const accepted = layout.restore(JSON.parse(saved))
stop() // unsubscribe when unmounting
```

The host handles storage, JSON parsing, failed writes and conflicts with late
responses. Restore a parsed version 1 snapshot before or after registration.
It replaces previous overrides, de-duplicates order and appends new panels in
registration order. Invalid data or an unsupported version returns false and
leaves the layout intact. A successful restore sends at most one change event.
Registration, release, resize and restore set persist to false.

A snapshot contains version, order and per-ID overrides in panels. Resizing
the container never overwrites the preferred geometry. Released plugins keep
their preferences and stack slots until registered again. Call `reset(id)`
to forget a panel's placement and visibility while keeping the stack, or
`reset()` to restore all defaults and registration order, including clearing
preferences for absent plugins. Store separate snapshots for different workspaces.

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
