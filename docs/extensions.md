# Choosing an extension boundary

[Palka](../README.md) · [First editor](first-editor.md) · [Scene](scene.md) · [Editing](editing.md)

Palka already accepts renderers, hit testers, tools, gestures and frame sources.
The optional packages discussed below are **design candidates**. Only the modules
listed in the [module guide](../README.md#module-guide) ship today.

## Start with a function

Use a normal import for a pure algorithm. Use a registration when a host needs to
choose behavior at runtime. Give an extension only the services it uses. Return
a cleanup function for each installation.

```js
import { Renderer } from 'palka/scene'
import { Card } from '../examples/layers/card.js'

class Outline extends Renderer {
  render({ ctx }, card) {
    ctx.strokeStyle = card.color
    ctx.strokeRect(...card.bbox.to_xywh)
  }
}

export function installOutline(pipeline, invalidate) {
  const remove = pipeline.register(Card, new Outline())
  invalidate()
  return () => {
    remove()
    invalidate()
  }
}
```

Install the normal card renderer with `registerDefault` if it should return when the
extension is removed. An explicit `register` replaces the previous explicit entry.
Releasing it reveals the default. The registry does not keep a stack of overrides.
An old cleanup function cannot remove a newer registration. Install independently
on each compatible view. Keep the hit tester on the scene if picking stays the same.

For an extension with several registrations, release them in reverse order. Stop
active gestures before removing their tools. Abort pending loads and release graphics
resources on disposal. A module running inside the application has the application's
privileges. This pattern assumes trusted code.

## What should be optional?

| Capability | Smallest useful boundary | Keep with the application |
| --- | --- | --- |
| Canvas or HTML overlays | An ordered set of layers per view, with invalidation and cleanup | Visibility rules, note editing and focus policy |
| Buttons, fields, panels and stage | Accessible DOM controls with value inputs, callbacks and removable listeners | Document state, history, styling and localization |
| Starter shapes | A sample rectangle or freehand path with bounds and picking | Constraints, file format and domain semantics |
| Canvas, SVG, WebGL or Skia | Per-view handlers and resource caches | Choice of backend, fonts and fallback policy |
| Keyframes and interpolation | Pure sampling of tracks at an explicit time | Animatable properties, expressions and editing rules |
| Bitmap animation | A time-to-asset lookup and bounded frame cache | Asset locations, missing-frame policy and storage |
| Video | A frame sink with timestamps, backpressure, finish and abort | Output settings, codec selection and destination |
| [Serialization](serialization.md) | Class registration, versioned records and ordered migration steps | Stable IDs, payload validation, migration logic and preservation of unknown data |
| Collaboration | Replaceable transport and presence service | Conflict rules, permission checks, persistence and local undo |

Promote an example to a public component when two editors can use it with the
same contract. A font outline, a diagram rectangle and a video layer can share
bounds and transforms while storing very different source data.

## Layers and UI

The [layers example](../examples/layers/) composes one artwork canvas, one
SVG connector, one transparent canvas and one HTML container. Keep a single logical `RenderView`
for a frame. Each surface owns its pixel density and resources. A minimap gets a
separate view. A selection change can redraw a single layer. A camera change
invalidates every world-anchored layer.

Import `RenderLayers` and the optional TypeScript interface `RenderLayer` from
`palka/rendering`. A layer implements `render(frame)`. The default frame type
is `RenderView`. Use `RenderLayers<MyFrame>` for extra data such as animation time.

```js
const layers = new RenderLayers()
const frames = new FrameScheduler(() => layers.render(view.renderView()))
layers.add(art)
const detach = layers.add(outline)
const stop = selection.watch('change', () => {
  layers.invalidate(outline)
  frames.request()
})
const stopView = view.watch('change', () => {
  layers.invalidate()
  frames.request()
})
frames.renderNow()
// On teardown
stop()
stopView()
detach()
frames.destroy()
```

Each new layer starts dirty. Register each object once. Call the returned
function or `layers.remove(layer)` to detach it. The caller owns cleanup.
A synchronous `render(frame)` visits dirty layers in registration order.
Repeated invalidations coalesce. Removal takes effect immediately. Additions
and invalidations during drawing take effect on the next call. If a layer
throws, the error propagates and pending work remains dirty for a retry.
Request the next frame explicitly, or drive rendering from your own loop.

Group passes that clear and redraw the same canvas or WebGL framebuffer
inside one layer. For export, compose only the outputs you want to include.
The host owns DOM order and input priority. Allow passive layers to pass events through. Keep keyboard focus, pointer
capture, IME composition and cancellation in the active control. Distinguish
editor-only content, printable annotations and temporary presence when exporting.
Measure memory before allocating another full-size canvas per control.

Build UI from the bottom up. Start with a button, a field and a numeric drag
control. A field needs separate preview, commit and cancel events so that fifty
changes during one drag make one undo step. Compose those controls into toolbars,
inspectors and a stage that owns surfaces. A host should be able to replace any
of these with native HTML or framework components.

## Vector graphics and text

Use the [render pipeline](scene.md#render-pipeline) to traverse a scene. A Skia
adapter can map `view.matrix.multiply(node.worldMatrix)` into its local transform
and draw a path or glyph run. Apply the backing scale once. For a raw WebGL
pass use [clipMatrix](view.md#camera) and set the viewport to the buffer size.
A backend that consumes absolute world matrices must avoid applying parent transforms
a second time.

Keep shaping, fallback fonts, line breaking and caret positions in a shared text
layout service. The renderer consumes positioned glyphs. Picking and HTML editing
read the same layout. A test that draws a string establishes only basic drawing.
Test ligatures, mixed writing directions, variable fonts, font replacement and
context loss separately. Keep native resources scoped to a graphics context.

## Animation and video

Separate time easing from interpolation of values. A sampler consumes a time and
returns an evaluated view of the document. Seeking to the same time should produce
the same output regardless of playback order. Preview and export share the sampler.

| Input | Check before shipping |
| --- | --- |
| Time | Hold, linear, ease-in, ease-out, ease-in-out, custom cubic Bézier, segment endpoints and overshoot |
| Numbers and points | Linear interpolation, explicit units and multidimensional channels |
| Angles and transforms | Shortest arc versus multiple turns, negative scales and parent transforms |
| Motion paths | Spatial Bézier tangents, distance along the curve and constant-speed motion |
| Colors | Color space, alpha and interpolation of transparent colors |
| Shapes | Compatible point order, closed paths and a defined fallback for incompatible topology |
| Discrete properties | Text, visibility and bitmap frames stay at the previous value until the next key |
| Procedural effects | Spring, bounce, expressions and time remapping must support deterministic seeking |

For example, sample a position in the middle of a cubic motion path:

```js
import { Point } from 'palka/geometry'
import { cubicPoint } from 'palka/bezier'

const path = {
  p0: new Point(10, 60), p1: new Point(70, -40),
  p2: new Point(210, 160), p3: new Point(260, 60)
}
const position = cubicPoint(path, 0.5)
```

Equal increments of the curve parameter can cover different distances. Use an
arc-length lookup when the object should move at a constant speed.

For video, choose a fixed output size and sample frame `i` at `i / fps`.
For a half-open interval starting at zero, render `Math.ceil(duration * fps)`
frames. At 24 fps a one-second clip has indices 0 through 23. Resolve all assets
for a frame before handing it to the encoder. Reuse buffers only when the encoder
has finished reading them. Flush the encoder and finalize the container on success.
Release pending frames on cancellation. Browser repaint timing belongs to preview.

## Shared documents

Run `node examples/board.mjs` after building. The [example](../examples/board.mjs) uses a [shared model](../examples/board.js) that
stores ordered strokes, stable IDs, local points and origins. The [Board codec](serialization.md#existing-file-formats)
keeps the original version 1 file layout. A separate set of applied operation IDs survives reload.
Each replica owns a camera and a local history. Neither is serialized into the board.

```json
{
  "version": 1,
  "strokes": [{ "id": "a", "origin": [0, 0], "points": [[0, 1], [6, 8]] }],
  "applied": []
}
```

Alice moves a stroke by 10 units. Bob concurrently moves it by 3. Restoring
Alice's original absolute position would erase Bob's edit. Instead, Alice's undo
publishes a new move of −10. Both replicas end at 3 even when the inverse arrives
first. Receiving the same operation twice has no extra effect.

This works for integer translations in a common coordinate system within the safe
integer range. The example uses an in-memory queue, trusted messages and a fixed
set of objects. It keeps every operation ID for clarity. It does not implement a
network protocol, editing of shared text, deletion, reparenting or a general CRDT.

Before connecting real clients, specify how to handle these cases:

- Persist pending writes until acknowledged. Resume from a revision and retry
  safely after reconnect. Compact deduplication data only at a known checkpoint.
- Validate schemas, limits, authorization and IDs. Preserve unknown extension data
  or open read-only. Never deserialize executable classes from a document.
- Resolve concurrent ordering, edits to deleted objects, group transforms and text
  ranges. Test the chosen merge rule under multiple delivery orders.
- Separate transient cursors and selections from durable edits. Preserve both
  versions and a recoverable draft when an edit cannot be merged.
- Keep large images, fonts and video out of the operation stream. Store stable asset
  references with a way to resolve them offline.
