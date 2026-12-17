# View and input

[Palka](../README.md) · [Data and geometry](data.md) · [Scene and rendering](scene.md) · [Editing](editing.md)

- [Viewport](#viewport)
- [Camera](#camera)
- [Scrollbars](#scrollbars)
- [Auto-pan during a drag](#auto-pan-during-a-drag)
- [Input](#input)
- [Cursors](#cursors)
- [Browser input](#browser-input)
- [Frame scheduling](#frame-scheduling)
- [Import map](#import-map)

## Viewport

`palka/viewport` combines a camera with a logical viewing area. It uses
`palka/camera`, `palka/geometry` and `palka/events`. It can run without a DOM,
scene, input adapter, renderer or animation loop.

```js
import { Viewport } from 'palka/viewport'
import { Rectangle } from 'palka/geometry'

const view = new Viewport({ width: 800, height: 600 })
view.fit(new Rectangle(0, 0, 320, 200), { padding: 20 })
const visible = view.rect // world coordinates
const pointer = view.toWorld(120, 80)
```

Each view gets its own camera by default. Pass `{ camera }` to share one.
Use `center(point, zoom)` to place a world point at the view center. For
a custom destination pass a local `area` to `fit`. A point keeps the current
zoom unless you supply an `emptyExtent` in world units or a lower `maxZoom`.

Call `view.resize(width, height)` when the logical size changes. Subscribe
to `resize` for layout and `change` for redraws. The latter receives the view
and the reason (`camera` or `resize`). Identical sizes are ignored. A display
density change alone needs a buffer redraw by the surface adapter.

```js
const stop = view.watch('change', () => frames.request())
// On unmount
stop()
view.destroy()
```

The host owns the frame scheduler and any subscriptions it creates.
Destroying a view disconnects it from the camera, including a shared camera.

## Camera

`palka/camera` uses `palka/events` and `palka/geometry`. Give each view its own
camera. Screen coordinates are local to the view. Apply device pixel scaling
in the renderer. The camera has no DOM, storage or scene dependencies.

```js
import { Camera } from 'palka/camera'
import { Point, Rectangle } from 'palka/geometry'

const camera = new Camera({ minZoom: 0.01, maxZoom: 50 })
const stop = camera.watch('change', (view, previousZoom, previousPan) => redraw(view))
camera.fit(bounds, new Rectangle(0, 0, 800, 600), { padding: 24 })
camera.zoomAt(new Point(120, 80), 1.25)
camera.panBy(new Point(10, 0))
const world = camera.toWorld(120, 80)
const screen = camera.toScreen(world.x, world.y)
const visible = camera.visibleRect(800, 600)
stop()
```

Use `set(zoom, pan)` to restore a view in one change. Pan is a frozen snapshot.
`place(world, screen, zoom)` positions a world point at a screen point after
clamping zoom. The default limits are 1e-6 and 1e6. A zero extent does not
constrain fit. Pass `maxZoom` to fit to limit enlargement for a single call.

Use the same world-to-screen matrix with Canvas and GPU renderers. For WebGL,
supply logical dimensions to `clipMatrix` and set the GPU viewport to the
drawing buffer dimensions. The helper maps top left to (-1, 1) and bottom
right to (1, -1). Skip zero-sized views.

```js
import { clipMatrix } from 'palka/camera'

const projection = new Float32Array(9)
const matrix = camera.matrix
clipMatrix(matrix, width, height, projection)
gl.uniformMatrix3fv(location, false, projection)
```

In a vertex shader multiply the column vector `vec3(position, 1.0)` by the
uniform mat3 on the left. Reuse the output buffer across frames.

### Camera controls

`CameraControls` accepts local screen positions from any input adapter.
Choose the gesture mode on press. The host draws the optional world-space
`zoomBox` and chooses the destination area for a completed box.

```js
import { CameraControls } from 'palka/camera'

const controls = new CameraControls(camera)
function down(input) { controls.begin(input.modifiers.primary ? 'zoom' : 'pan', input) }
function drag(input) { controls.move(input) }
function up(input) {
  const bounds = controls.end(input, input.modifiers.shift ? 1 / 1.5 : 1.5)
  if (bounds) camera.fit(bounds, area)
}
function wheel(input) { controls.wheel(input, input.modifiers.ctrl ? 'zoom' : 'pan') }
```

Redraw the preview on drag, release and cancellation. Call `controls.cancel()`
on interruption. Panning is immediate. The optional `horizontal` wheel mode
redirects vertical-only scrolling to the horizontal axis.

### Hand tool

`HandTool` in `palka/camera` is a ready-made pan and zoom mode. It shares
the camera controls with wheel navigation. Pass local screen coordinates
in logical pixels. The host supplies the available area and draws the
optional world-space zoom box with its own renderer.

```js
import { Camera, CameraControls, HandTool } from 'palka/camera'
import { Rectangle } from 'palka/geometry'
import { Tools } from 'palka/tools'

const camera = new Camera()
const hand = new HandTool(new CameraControls(camera), {
  fit: box => camera.fit(box, new Rectangle(0, 0, 800, 600)),
  update: tool => console.log(tool.cursor, tool.zoomBox)
})
const tools = new Tools({}, [{ name: 'draw' }, hand])
const release = tools.temporary('hand') // Space down
hand.setZoom(true) // bind to a modifier or a toolbar action
hand.pointerdown({ screenX: 40, screenY: 20 })
hand.pointerdrag({ screenX: 200, screenY: 160 })
hand.pointerup({ screenX: 200, screenY: 160 })
release() // Space up
```

Forward pointer samples only to the active tool. Bind Escape to
`tools.cancel()` and discard the remaining events for that press. A pan
keeps the displacement already applied. Cancelling a zoom drops its box.
Changing the modifier during a drag cannot turn a pan into a zoom or vice
versa. For click zoom use `setZoom(true, reverse)`. The default factor is
1.5 and reverse uses its reciprocal. Deactivation resets both flags.
Subscribe to camera changes for scene redraws. Tool updates cover the
cursor and zoom box. No keyboard listener or DOM is required.

## Scrollbars

Use `Scrollbars` from `palka/camera` for two overlay tracks on a freely pannable
surface. The camera owns the position. The application supplies world bounds,
input routing, visibility and rendering. A Canvas overlay, SVG or WebGL pass
can all use the same rectangles.

```js
import { Camera, Scrollbars } from 'palka/camera'
import { Rectangle } from 'palka/geometry'

const camera = new Camera()
let content = new Rectangle(-100, 0, 4000, 1200)
const bars = new Scrollbars({
  camera,
  bounds: () => content,
  padding: 120,
  hitSize: 16,
  onChange: () => requestOverlay()
})
bars.resize(800, 600)

function requestOverlay() {
  // Schedule a pass in your renderer.
}
const stop = camera.watch('change', requestOverlay)
function render(draw) {
  for (const axis of ['horizontal', 'vertical']) {
    if (!bars.needed(axis)) continue
    const { track, thumb } = bars.geometry(axis)
    draw(track, thumb, bars.hovered === axis || bars.active === axis)
  }
}

function updateDocument(nextBounds) {
  content = nextBounds
  bars.invalidate()
  requestOverlay()
}
// On teardown, unsubscribe with stop().
```

- **Coordinates.** Pass local screen coordinates to `pointerdown` and
  `pointermove`. Size, padding, thickness and hit size are logical pixels.
  Apply the backing surface pixel ratio only when drawing.
- **Bounds.** Return a world-space rectangle or `null`. The first relevant
  query snapshots it. Call `invalidate()` after edits, undo or a document
  replacement. Camera movement and `resize(width, height)` reuse the snapshot.
  The range covers the union of content and view plus padding. When the
  content fits entirely inside the view, that axis needs no track.
- **Gestures.** If `pointerdown(point)` returns true, capture that pointer
  and route its moves and release exclusively to the scrollbars. An empty
  track press centers the thumb under the pointer. The range is fixed for
  that drag. Call `pointerup()` to finish or `cancel()` to restore the initial
  pan at the same zoom. A resize ends the drag. Notify `pointerleave()`
  when the pointer leaves the surface. Keep pointer capture and focus
  policy in the host, for example with [DomInput](#browser-input).
- **Visibility.** `needed(axis)` handles overflow and tiny tracks.
  `onChange` requests feedback for hover and drag transitions. The host can
  keep tracks visible, fade them or supply keyboard-accessible DOM controls.

For a timeline or a fixed document range, calculate one axis directly.
The track starts at zero. Use the same units for view, extent and offset.

```js
import { scrollbarGeometry } from 'palka/camera'

// 10 seconds visible, starting 15 seconds into a 40-second clip.
const axis = scrollbarGeometry({ track: 200, view: 10, extent: 40, offset: 15 })
// start = 75 px, length = 50 px, travel = 150 px, range = 30 seconds
const secondsPerPixel = axis.travel ? axis.range / axis.travel : 0
```

## Auto-pan during a drag

`AutoPan` in `palka/camera` returns the camera displacement for one frame.
Use logical screen units for the pointer, margin and viewport, even on a
high-DPI canvas. Pass a rectangle with `x` and `y` to inset the active area.

```js
import { AutoPan } from 'palka/camera'

const edge = new AutoPan({ margin: 40, maxSpeed: 900 })

// Call from your frame loop while a marquee or move gesture is active.
function advanceDrag(view, pointer, elapsedMs, updateDrag) {
  const delta = edge.step(pointer, view, Math.min(elapsedMs, 50) / 1000)
  if (delta.is_zero) return false
  view.camera.panBy(delta)
  updateDrag(view.toWorld(pointer.x, pointer.y))
  return true
}
```

Store the latest local pointer as `{ x, y }`. Start the loop after the drag
threshold. Keep requesting frames while the function returns true, even
with a stationary pointer. Restart on movement and stop on release, cancel
or teardown. Reuse the current preview and commit once on release.
Speed increases quadratically toward an edge and stays capped outside
the view, including diagonal motion. The example limits long frame gaps.

### Let Palka schedule frames

Use one `AutoPanController` per view when the editor has no continuous
frame loop. Pass local pointer coordinates after the drag threshold.
The controller copies the latest coordinates, reads fresh bounds each frame
and limits a long frame to 50 ms of travel.

```js
import { AutoPanController } from 'palka/camera'

function createEdgeScroll(view, preview) {
  return new AutoPanController({
    bounds: () => view,
    pan(delta, pointer) {
      view.camera.panBy(delta)
      preview(view.toWorld(pointer.x, pointer.y))
    }
  })
}
```

Call `scroll.update(pointer)` alongside the normal drag preview. The frame callback
refreshes it while scrolling with a stationary pointer. Keep the original
drag anchor and read live modifiers. Stop before commit or cancellation,
including tool changes and focus loss. Destroy the controller on unmount.
Returning to the center stops the loop on the next frame. A later update
can restart it. For tests or other hosts, supply a frame source through
`frames` and a monotonic millisecond clock through `now`.

## Input

`palka/input` exports the TypeScript types `InputEvent<Target>`, `InputType`,
`Modifiers` and `ModifierKeys`, and the function `getModifiers`. An adapter
chooses the primary key (`ctrl` by default, `meta` or `either`). Pass a full
snapshot of the flags. Missing flags are false. A modifier keydown or keyup
takes precedence over its own flag.

```ts
import { getModifiers, type InputEvent } from 'palka/input'

const event: InputEvent<string> = {
  type: 'pointerdown', target: 'layer-1',
  screenX: 20, screenY: 40, worldX: 10, worldY: 20,
  pointerType: 'pen', pressure: 0.6,
  modifiers: getModifiers({ shiftKey: true }, 'meta')
}
```

Screen coordinates start at the view origin, in the same units as Camera.
Keyboard adapters can use zero coordinates. Pass optional device fields directly
and extend the interface for application-specific data. Tools can consume the
same events from a browser, a native adapter or a test.

### Pointer gestures

`PointerTracker` from `palka/input` tracks one press at a time. Use one per
view for exclusive gestures, or one per contact for independent gestures.
Samples have local `screenX` and `screenY` and an optional `pointerId` (default
0). The tracker retains the first and latest samples by reference until the
gesture ends. Supply a fresh sample for each move.

```js
import { PointerTracker } from 'palka/input'

const pointer = new PointerTracker({ dragThreshold: 3 })
function down(input) {
  if (pointer.down(input)) tool.press(input)
}
function move(input) {
  const phase = pointer.move(input)
  if (phase === 'start') tool.beginDrag(pointer.start)
  if (phase === 'start' || phase === 'drag') tool.drag(input)
}
function up(input) {
  if (pointer.up(input.pointerId ?? 0)) tool.release(input)
}
```

A move is `ignored` without a matching press, or `pending` until the distance
exceeds the threshold (default 0). Check `owns(id)` before changing UI state.
Use `cancel(id)` for a device cancellation and `cancel()` for focus loss.
The adapter owns capture and decides whether to commit or revert edits.

## Cursors

Use one `Cursor` per independent surface. Both `Cursor` and `CursorTheme` work
without a browser. For import maps, include `palka/events` with `palka/input`.
Attach `DomCursor` to an HTML or SVG element, including a WebGL canvas.

```js
import { Cursor, CursorTheme } from 'palka/input'
import { DomCursor } from 'palka/dom'

const cursor = new Cursor('crosshair')
const theme = new CursorTheme()
theme.register('rotate', {
  url: '/rotate.png',
  variants: [{ url: '/rotate@2x.png', density: 2 }],
  hotspot: { x: 3, y: 3 },
  fallback: 'crosshair'
})
const binding = new DomCursor(canvas, cursor, { theme })
cursor.set('rotate')
const release = cursor.temporary('grabbing', { priority: 10 })
cursor.set('text')
release() // Shows text. Also release on cancellation.
binding.dispose() // Restore the original inline style on unmount.
```

The highest priority wins, with the newest override breaking ties. The default
priority is zero. Release functions are independent and safe to call twice.
`clear()` removes all overrides. For a custom renderer, read `cursor.current`
and subscribe with `cursor.watch('change', name => draw(name))`. The returned
function unsubscribes. Repeating the same visible value emits no event.

Omit the theme for native CSS names. Registration accepts a native name,
an image or a lazy function producing either. It returns an unregister function.
Call `theme.invalidate()` when switching palettes to regenerate cached artwork.
For static previews, use `DomCursor.css(theme.resolve(name))`.
Hotspots are logical pixels, independent of camera zoom. Forced colors bypass
the theme. Unknown CSS names fall back to the default pointer.

## Browser input

`palka/dom` depends on `palka/input`. Attach to a canvas (2D or WebGL), an SVG
root or an HTML surface. The adapter never opens a rendering context.

```js
import { DomInput } from 'palka/dom'

const input = new DomInput(surface, {
  toWorld: (x, y) => camera.toWorld(x, y),
  accept: event => event.button === 0,
  pointerdown: event => editor.begin(event),
  pointerdrag: event => editor.update(event),
  pointerup: event => editor.commit(event),
  pointercancel: reason => editor.cancel(reason),
  wheel(event, native) {
    native.preventDefault()
    editor.scroll(event.deltaX, event.deltaY, native.deltaMode)
  }
})
input.attach()
input.dispose()
```

All handlers are optional. The first accepted press owns capture until release
or cancellation. The default filter accepts button 0. Return false from
`capture(input, event)` to track a press without requesting capture, for example
when dismissing a menu. Hover-only bindings do
not capture. Set `dragThreshold` in logical pixels. `pointerstartdrag` runs once
before the first `pointerdrag`. Read `input.pointer` for current gesture state.
`cancel()` ends a gesture. `dispose()` also removes listeners. Calls to
`attach(signal?)` and `dispose()` are idempotent and can be paired repeatedly.

Handlers receive plain data and the native event separately. The host chooses
browser defaults, touch-action, focus and keyboard shortcuts. Wheel deltas
retain native units. `dblclick` and `contextmenu` are opt-in. Keyboard adapters
can use `makeInputEvent('keydown', event, surface, options)` without layout.

`screenX/Y` are CSS pixels from the surface's bounding box. Default world
coordinates equal screen coordinates. For SVG viewBox, nested transforms or
CSS transforms use the third argument of `toWorld(x, y, event)` to map client
coordinates directly. Use one inverse transform, including the camera if
already applied. For example, with a mounted, invertible SVG group:

```js
const input = new DomInput(svg, {
  toWorld(x, y, event) {
    return new DOMPoint(event.clientX, event.clientY)
      .matrixTransform(group.getScreenCTM().inverse())
  },
  resolveTarget: event => nodes.get(event.target.closest('[data-id]')?.dataset.id),
  pointerdown: event => select(event.target)
})
```

Capture redirects subsequent events to the surface. For picking during a drag
use geometric hit testing or the initial target on `input.pointer.start`.
Pass `modifiers` as a snapshot or a function of the native event to override
the default Control primary key.

## Frame scheduling

Use one scheduler per independently updated view. A renderer and a UI panel
can each subscribe to the same model and draw at most once per scheduled frame.
Palka's core does not require specific controls or a UI framework.

```js
import { FrameScheduler } from 'palka/frame'

const frames = new FrameScheduler(() => draw(model))
const stop = model.watch('update', () => frames.request())
frames.renderNow() // initial draw, also useful after resizing a canvas

// On unmount
stop()
frames.destroy()
```

Repeated `request()` calls share one pending frame. A request made while drawing
schedules the next frame. Use `cancel()` to drop a pending draw, `renderNow()`
to replace it with an immediate draw, and `destroy()` to stop permanently.
The optional second constructor argument supplies `requestAnimationFrame`
and `cancelAnimationFrame` for another window, a custom loop or tests.

### Surface dimensions

For WebGL 2, [WebGLSurface](webgl.md) consumes the same metrics as CanvasSurface.

Use `observeSurface` from `palka/dom` on the layout container. It reports
CSS size and integer buffer dimensions on resize or display density changes.
Keep input and Camera in CSS units. Scale Canvas drawing by the effective
ratios or set the WebGL viewport to the buffer dimensions. For a fixed output
scale use `surfaceMetrics(width, height, ratio)`. Physical print DPI belongs
to the document or export settings.

```js
const stop = observeSurface(host, size => {
  canvas.style.width = size.width + 'px'
  canvas.style.height = size.height + 'px'
  canvas.width = size.pixelWidth
  canvas.height = size.pixelHeight
  ctx.setTransform(size.pixelRatioX, 0, 0, size.pixelRatioY, 0, 0)
  draw()
})
// On unmount
stop()
```

## Import map

Run `npm ci` and `npm test` to build and test the public entry points.
The build emits ES modules and TypeScript declarations in
`dist/types`. For a browser app, serve the required JavaScript files and map their
public names before loading the application.

```html
<script type="importmap">
{
  "imports": {
    "palka/actions": "/palka/actions.js",
    "palka/animation": "/palka/animation.js",
    "palka/animation-handles": "/palka/animation-handles.js",
    "palka/bezier": "/palka/bezier.js",
    "palka/camera": "/palka/camera.js",
    "palka/webgl-pipeline": "/palka/webgl-pipeline.js",
    "palka/webgl": "/palka/webgl.js",
    "palka/canvas": "/palka/canvas.js",
    "palka/canvas-paint": "/palka/canvas-paint.js",
    "palka/canvas-pipeline": "/palka/canvas-pipeline.js",
    "palka/clipboard": "/palka/clipboard.js",
    "palka/assets": "/palka/assets.js",
    "palka/paint": "/palka/paint.js",
    "palka/appearance": "/palka/appearance.js",
    "palka/color": "/palka/color.js",
    "palka/dom": "/palka/dom.js",
    "palka/dom-clipboard": "/palka/dom-clipboard.js",
    "palka/events": "/palka/events.js",
    "palka/frame": "/palka/frame.js",
    "palka/geometry": "/palka/geometry.js",
    "palka/gizmo": "/palka/gizmo.js",
    "palka/history": "/palka/history.js",
    "palka/hit": "/palka/hit.js",
    "palka/input": "/palka/input.js",
    "palka/inspector": "/palka/inspector.js",
    "palka/interaction": "/palka/interaction.js",
    "palka/keyframes": "/palka/keyframes.js",
    "palka/layout": "/palka/layout.js",
    "palka/motion": "/palka/motion.js",
    "palka/notifications": "/palka/notifications.js",
    "palka/number": "/palka/number.js",
    "palka/path": "/palka/path.js",
    "palka/shapes": "/palka/shapes.js",
    "palka/preview": "/palka/preview.js",
    "palka/properties": "/palka/properties.js",
    "palka/serialization": "/palka/serialization.js",
    "palka/registry": "/palka/registry.js",
    "palka/rendering": "/palka/rendering.js",
    "palka/scene": "/palka/scene.js",
    "palka/selection": "/palka/selection.js",
    "palka/session": "/palka/session.js",
    "palka/shortcuts": "/palka/shortcuts.js",
    "palka/snapping": "/palka/snapping.js",
    "palka/targets": "/palka/targets.js",
    "palka/text-input": "/palka/text-input.js",
    "palka/tools": "/palka/tools.js",
    "palka/transform": "/palka/transform.js",
    "palka/ui": "/palka/ui.js",
    "palka/viewport": "/palka/viewport.js"
  }
}
</script>
```
