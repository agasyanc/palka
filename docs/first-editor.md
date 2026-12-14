# Your first layered editor

[Palka](../README.md) · [Working example](../examples/layers/) · [Extensions](extensions.md)

Open the [live editor](https://agasyanc.github.io/palka/#layers) or follow the [setup instructions](../README.md#run-locally). The example uses
plain JavaScript and the built files in `dist/`. Serve the repository root so
the [import map](../examples/layers/index.html) can resolve those files. When
editing library code, rebuild with `npm run build` and refresh the browser.

## 1. Give each card local geometry

Read [card.js](../examples/layers/card.js). A card has an ID, an origin and a color.
Its local rectangle starts at zero. Moving a card changes its position and leaves
the rectangle alone. The pointer tester converts the world point to those same
local coordinates. This works even if a parent rotates the card.

```js
class CardHitTester extends HitTester {
  test(point, card) {
    return card.bbox.contains(card.world_to_local(point)) ? card : null
  }
}
```

The example edits position only. Both snapshot methods copy the point. Applying
a snapshot calls `transformChanged()` so that undo updates matrices, bounds and
observers. Include every mutable property of a gesture in its snapshots.

## 2. Register picking and painting separately

In [editor.js](../examples/layers/editor.js) the scene owns the hit testers and the
Canvas pipeline owns its renderers.

```js
pipeline.registerDefault(Card, new CardRenderer())
scene.hitTesters.register(Card, new CardHitTester())
```

The pipeline applies local transforms before calling the renderer. Drawing at
`card.position` inside the renderer would translate the card twice.
`scene.findChild` checks direct children from front to back. Try the overlap
between the two cards. The coral card wins because it was added last. Nested
groups need a traversal policy, described in [Scene](scene.md#scene).

## 3. Compose four layers

| Back to front | Coordinates | Input | Redraw |
| --- | --- | --- | --- |
| Artwork canvas | Local geometry through the world and camera matrices | Drag and arrow keys | Model, camera or size changed |
| SVG connector | Card centers in world coordinates, camera matrix on the group | Passive | Geometry or camera changed |
| Transparent canvas | World bounds, outline width divided by zoom | CSS `pointer-events: none` | Selection or artwork changed |
| HTML note | World anchor projected to logical CSS pixels | Native button and text field | Move the anchor when the artwork moves |

```mermaid
flowchart LR
  Pointer --> DomInput --> Transaction --> Scene
  Scene --> FrameScheduler
  Viewport --> FrameScheduler
  Selection --> FrameScheduler
  FrameScheduler --> View[One RenderView per frame]
  View --> Artwork[Artwork canvas]
  View --> Link[SVG connector]
  View --> Outline[Selection canvas]
  View --> Pin[HTML note]
```

Use `RenderLayers` from `palka/rendering` to decide which outputs need work.
The scheduler decides when to draw. Selecting a card only invalidates the outline.
Moving a card or changing the camera invalidates all four outputs.
The SVG group uses the same matrix as the artwork. Dividing the endpoint radius
by zoom keeps the dots four CSS pixels wide in radius.

Capture the view once. Refresh the scene's world matrices after model changes
and before reading bounds. The pin projects a local point through the node and
then the view. Its label keeps the browser's text size at every zoom.

```js
const frame = view.renderView()
const world = first.local_to_world(new Point(12, 0))
const pin = frame.matrix.transformPoint(world)
```

`observeSurface` measures the stage. Each `CanvasSurface` resizes its own backing
buffer. A density change can leave logical width and height unchanged, so the resize
callback explicitly requests a redraw. Multiplying the HTML position or pointer
coordinates by device pixel ratio would misalign the layers.

The parent element owns visual order. A canvas draw call cannot place graphics
above a sibling HTML element. Put a second canvas later in the stack when needed.
Keep the HTML input mounted while it has focus. Its draft here is temporary UI
state and disappears on unmount. Persist actual document text through a command.

## 4. Turn a drag into one change

1. On pointer down, refresh transforms, pick the card and capture the starting position.
2. On drag, pass the world-space delta to `translate`. Scene updates schedule a frame.
3. On pointer up, commit the transaction. An unchanged snapshot creates no history entry.
4. On Escape, call `input.cancel()`. The cancellation callback restores the snapshot.
   The same callback handles pointer cancellation, blur and disposal during a drag.

`DomInput` is attached to the artwork canvas. The note is its sibling, so clicking
its input and using the arrow keys there keeps the gesture inside native HTML.
This example supports single selection. Add a [target resolver](editing.md#operation-targets)
before supporting selections that can include both a group and its child.

## Mount and unmount

Copy the [layers directory](../examples/layers/) into your app. Load `editor.css`
once. Supply Palka through your package resolver or import map. Adjust relative paths
in these snippets to your project. Only the plain JavaScript example runs in this
repository. The framework snippets illustrate the lifecycle boundary.

### Plain JavaScript

```js
import { mountEditor } from './layers/editor.js'

const unmount = mountEditor(document.querySelector('#editor'))
// Call unmount() before removing or replacing the host.
```

### Stimulus

```js
import { Controller } from '@hotwired/stimulus'
import { mountEditor } from './layers/editor.js'

export default class extends Controller {
  connect() { this.unmount = mountEditor(this.element) }
  disconnect() { this.unmount?.() }
}
```

### React

```jsx
import { useEffect, useRef } from 'react'
import { mountEditor } from './layers/editor.js'

export function Editor() {
  const host = useRef(null)
  useEffect(() => mountEditor(host.current), [])
  return <div ref={host} />
}
```

### Vue

```vue
<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { mountEditor } from './layers/editor.js'
const host = ref(null)
let unmount
onMounted(() => { unmount = mountEditor(host.value) })
onUnmounted(() => unmount?.())
</script>

<template><div ref="host"></div></template>
```

Mount once per host. The cleanup function cancels active input, disconnects observers,
releases subscriptions and removes the panel. Keep a long-lived document outside
the mount function if it must survive a route change. A second viewport can share
that document and keep its own camera, selection and renderer registrations.

## Check your integration

- Drag a card, press Escape before releasing, and verify that Undo still targets the previous committed edit.
- Click the overlap, drag the coral card away, then undo and redo.
- Open the note, type a draft, zoom, and verify that the draft survives and the pin follows the violet card.
- Resize the host, move it between displays, and check alignment at different pixel densities.
- Unmount during a drag and mount again. One pointer movement should cause one edit.
