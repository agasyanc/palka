# Paint

[Palka](../README.md) · [Appearance and styles](appearance.md) · [Studio](studio.md#linked-styles)

Use `palka/paint` independently or pass its immutable values to a fill or stroke.
Runtime dependencies are `palka/color` and `palka/geometry`. For the scoped package use
`@agasyanc/palka/paint`. The library stores data without browser or GPU objects.

## Interactive editor

[Open Paint](https://agasyanc.github.io/palka/#paint) · [Example source](../examples/paint.js)

Choose **Image** to try Cover, Contain, Stretch and Original size on a
landscape. Choose **Pattern** to change how a tile repeats. Drag the paint
or use the arrow keys to move it. **Rotate 15°**, **Smaller** and **Larger**
act around the frame center. **Reset transform** keeps the fit or repeat mode.
Escape cancels a drag. Each gesture or button change is one Undo step.
Switching to a bitmap keeps the last gradient and its stops. Switching back
to a bitmap preset starts from its defaults. The time slider is for gradients.

1. Drag the dark and light handles on **Linear** to change the endpoints.
   Try **Radial** to move the center and adjust the radius horizontally.
   In **Conic**, drag the outer handle around the center to set the angle.
   Switching type keeps the stops and resets the handles for that type.
2. Click the strip below the canvas to insert a stop using the selected
   color. Keep dragging before releasing to position it in the same edit.
   **Add stop** inserts at the midpoint of the widest gap.
3. Pick a stop on the strip or in the list. The list retains creation order
   so coincident stops remain selectable. Change its color or enter a
   percentage. **Remove** keeps at least two stops.
4. Drag a stop past its neighbor. Try Escape before releasing, then repeat
   and release. **Undo** and **Redo** replay the whole gesture.
5. Press **Play** to animate the selected stop across the ramp and back over
   four seconds. **Pause** freezes the preview. Scrub the time slider to see
   a particular frame. **Stop** or Escape returns to the editable base.
   The preview creates no history entries and preserves pending Redo.

With the canvas focused, press **A** for the dark handle, **B** for the
light handle or **S** for the selected stop. Use the arrow keys to move by
one CSS pixel or one percentage point. Hold Shift for ten. Delete removes
the selected stop in stop mode. Use Ctrl or Command with Z for Undo and
add Shift for Redo. Native fields retain their own text-editing shortcuts.

### How the example works

- `GradientGizmo` uses `paintTransform` for coordinate conversion.
  `GizmoGroup` gives existing handles priority over insertion. The strip
  stays linear across all three types.
- `paintDrag` implements the Interaction contract. `InteractionController`
  drives one `Transaction` per press. Every preview starts from the same
  immutable gradient. Escape, capture loss and window blur cancel the edit.
- `previewTrack` addresses the selected stop by its stable ID. A `Track`
  with eased segments and `EvaluationContext.at()` samples an independent
  pose for each frame. This is a playback demonstration. It does not save
  keyframes in the document.
- `CanvasPaint` resolves the preview and `CanvasSurface` handles high DPI.
  The example owns the UI, handle layout, defaults and animation timing.
  Use `mountPaint(host)` on a dedicated empty element with the gallery CSS.
  Call the returned cleanup function before removing the host.

## Share one gradient

```js
import { LinearGradient, GradientStop, SolidPaint } from 'palka/paint'
import { Appearance, Fill, Stroke, Style } from 'palka/appearance'

const stops = [
  new GradientStop({ id: 'sun', offset: 0, color: '#ffb040' }),
  { id: 'sky', offset: 1, color: '#5136dd' }
]
const ramp = new LinearGradient({
  start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, stops
})
const body = new Fill({ id: 'body', paint: ramp })
const edge = new Stroke({ id: 'edge', paint: ramp, width: 3 })
const style = new Style(new Appearance([body, edge]), 'sunset')

console.assert(body.paint === edge.paint)
const white = new Fill({ paint: '#fff' })
if (white.paint instanceof SolidPaint) console.log(white.paint.color.toHexString())
```

A `Color` or a hex or RGB string is shorthand for `new SolidPaint(value)`.
`Paint.from(value)` performs the same normalization. The previous development
API exposed color channels directly on `fill.paint`. Read `paint.color.r` on
a solid now. A gradient has multiple colors, each with its own alpha.

## Coordinates

```js
import { RadialGradient, ConicGradient } from 'palka/paint'

const center = { x: 0.5, y: 0.5 }
const light = new RadialGradient({ center, radius: 0.5, stops })
const sweep = new ConicGradient({ center, angle: Math.PI / 2, stops })
const fixed = ramp.with({ space: 'local', end: { x: 120, y: 0 } })
```

| Option | Meaning |
| --- | --- |
| `space: 'bounds'` (default) | Positions relative to the local geometry box. Multiply x by width and y by height, then add the box origin. Radius uses the shorter side. |
| `space: 'local'` | Coordinates and radius in local geometry units. Useful for horizontal and vertical lines with a zero-size axis. |
| `start`, `end` | Linear endpoints. Coordinates may extend outside the box. |
| `center`, `radius`, `focal` | Radial outer circle and inner point. Radius is finite and nonnegative. A centered focal point follows center edits unless the patch gives a focal point. |
| `center`, `angle` | Conic origin and starting angle in radians from the positive x axis toward positive y. Default angle is zero. |

Inputs accept finite x and y values, including Palka Points. The stored coordinates
are frozen pairs. Studio uses the final ordered color for a zero-length linear
gradient or a zero radius. See the [Canvas example](../examples/studio/editor.js).

## Paint transforms

`paintTransform(paint, bounds?, localToTarget?)` returns a fresh Matrix for
control points. The gradient's optional `transform` is a finite, invertible
affine matrix copied on input. Coordinates first map into the local box
(`bounds` only), then through the paint matrix in local units, then through
the optional target matrix. A local translation of 10 always moves a handle
10 local units, independent of the width of the box.

```js
import { paintTransform } from 'palka/paint'
import { Matrix } from 'palka/geometry'

const box = { x: 20, y: 30, width: 100, height: 40 }
const shifted = ramp.with({ transform: Matrix.translation(10, 0) })
const local = paintTransform(shifted, box)
console.assert(local.transformPoint(shifted.start).x === 30)
const screen = paintTransform(shifted, box, Matrix.scale(2, 2))
console.assert(screen.transformPoint(shifted.end).x === 260)
```

Pass local geometry bounds before stroke expansion. The `local` space ignores
the box. Zero dimensions are valid for lines and can collapse the resulting
matrix. Check `isInvertible` before mapping pointer coordinates back to paint
space. Object, camera and device transforms belong to the drawing context.
Use the target matrix for e.g. overlay handles. Do not apply it twice.

## Canvas paint registry

```js
import { CanvasPaint } from 'palka/canvas-paint'

const paints = new CanvasPaint()
function draw(ctx, path, item, bounds) {
  const source = paints.resolve(ctx, item.paint, bounds)
  if (source === null) return
  ctx.fillStyle = source
  ctx.fill(path, item.rule)
}
```

Use the same source for `strokeStyle`. The caller controls opacity, blending,
stroke parameters and drawing. The registry works with Canvas 2D and
OffscreenCanvas contexts. It has no global registrations. Prefer one instance
per renderer. Supply a box for `bounds` gradients. Missing or invalid bounds
throw. Unsupported paints return null.

Linear transforms map both endpoints. Radial and conic paint transforms
support translation, rotation, uniform scale and reflection. A reflected
conic reverses the stops. Native circular gradients cannot represent a
paint-only shear or nonuniform scale. For those cases `supports(paint)`
returns false and `resolve` returns null. Register a specialized adapter
to handle them. These limits do not apply to the object's own canvas transform.

```js
import { Paint } from 'palka/paint'

class Accent extends Paint {
  kind = 'accent'
  constructor() { super(); Object.freeze(this) }
}
class CanvasAccent {
  create(ctx, paint, bounds) { return '#6147dc' }
}
const release = paints.register(Accent, new CanvasAccent())
// Render using the same registry, then release when the plugin is removed.
release()
```

A renderer implements `create(ctx, paint, bounds)` and optionally
`supports(paint)` for capability checks before drawing and picking. Use
`supports` to exclude unsupported variants from picking. Releasing an override
restores the built-in adapter. Custom adapters own their caches and lifetimes.

Treat resolved gradients as read-only. Built-ins keep up to two sizes per
immutable gradient per context, compare bounds numerically and reuse stop
colors. Local gradients ignore size. Changing a paint produces a fresh key.
The cache uses weak references to contexts and paints.

### Resolution benchmark

Run `npm run build` then `node scripts/benchmark-canvas-paint.mjs` with Chrome
installed. Times below are medians in milliseconds for 10,000 source resolutions
in headless Chrome 159 after three warmups and 15 measured rounds. The baseline
is the previous Studio resolver. The timed loop excludes drawing, layout,
geometry calculation and creating the paint models.

| Source | Studio before | CanvasPaint |
| --- | ---: | ---: |
| Shared solid | 1.2 | 0.6 |
| Shared local linear | 19.6 | 0.7 |
| Shared bounds linear | 19.3 | 0.7 |
| Shared radial | 20.2 | 1.2 |
| Shared conic | 18.9 | 1.2 |
| Alternating two widths | 19.1 | 0.8 |
| Different width for every object | 20.0 | 14.5 |
| Distinct linear paints, warm registry | 19.9 | 1.4 |
| Distinct linear paints, fresh registry | 20.1 | 15.7 |

All gradients share three immutable stops. Even a fresh registry benefits
from previously formatted stop colors. The distinct-width case rebuilds
native gradients. The results describe source preparation only.

## Stop identity and order

Keep at least two stops. Offsets range from 0 to 1 inclusive. Supply unique
IDs within the gradient or let `crypto.randomUUID()` generate them. Save the IDs
with the document. The `stops` array retains author order. Render with
`orderedStops()` to sort by offset and preserve author order on ties. Use
equal offsets with different colors for a sharp edge.

```js
const hard = ramp.addStop({ id: 'gold', offset: 0.5, color: '#ffc000' })
                 .addStop({ id: 'blue', offset: 0.5, color: '#3355ff' })
const moved = hard.updateStop('gold', { offset: 0.7 })
console.assert(moved.getStop('sky') === ramp.getStop('sky'))
console.assert(moved.orderedStops()[1].id === 'blue')
const softer = moved.removeStop('blue')
```

`getStop(id)` returns undefined for an unknown ID. Edits reject missing targets,
duplicate IDs and attempts to rename a stop. Equivalent edits return the same
paint. Geometry and stop changes use `with(patch)`. Pass an explicit `stops`
array to reorder coincident stops.

## Shared edits and animation

```js
import { History, Transaction } from 'palka/history'

const history = new History()
new Transaction().run(history, [style], () => {
  style.appearance = style.appearance.update('body', { paint: moved })
})
console.assert(style.appearance.get('edge').paint === ramp)
history.undo()
console.assert(style.appearance.get('body').paint === ramp)
history.redo()
```

Editing a style affects all linked shapes. Only the addressed fill changes.
For a local edit see [detaching a shape](appearance.md#shapes-and-shared-styles).

Address the stop by ID even when it crosses another stop. Evaluate a temporary
paint for each frame and leave the style and history untouched.

```js
import { Property, ValueType } from 'palka/properties'
import { PropertyAddress, Track, EvaluationContext } from 'palka/animation'

const offset = new Property('offset', ValueType.number, stop => stop.offset)
const address = new PropertyAddress(style.id, offset, {
  path: ['appearance', 'body', 'paint', 'stops', 'gold']
})
const track = new Track(address, [{time: 0, value: 0.1}, {time: 1, value: 0.9}])
const frame = new EvaluationContext(0.75, [track])
const value = frame.read(address, moved.getStop('gold'))
const pose = moved.updateStop('gold', {offset: value})
```

Clamp overshooting offsets before updating a stop. The application resolves
the address, chooses the owner and passes the resulting value to the renderer.

## Images and patterns

[Try the controls](https://agasyanc.github.io/palka/#paint) · [Studio](studio.md#linked-styles) · [Shared sample artwork](../examples/bitmap-paints.js)

`ImagePaint` and `PatternPaint` are immutable. Each stores an asset ID and
placement parameters. Use them with Fill or Stroke and edit with `with()`.
The same asset can appear once in one shape and repeat in another.

```ts
import { Assets } from 'palka/assets'
import { CanvasPaint, type CanvasImageAsset } from 'palka/canvas-paint'
import { ImagePaint, PatternPaint } from 'palka/paint'
import { Matrix } from 'palka/geometry'
import { Appearance, Fill, Stroke } from 'palka/appearance'

const assets = new Assets<CanvasImageAsset>()
const paints = new CanvasPaint({ assets })
assets.lazy('cover', async signal => {
  const response = await fetch('/art/cover.png', { signal })
  if (!response.ok) throw new Error('Image unavailable')
  return createImageBitmap(await response.blob())
}, image => { if ('close' in image) image.close() })

const photo = new ImagePaint({ asset: 'cover', fit: 'cover', position: {x: .5, y: 0} })
const tile = new PatternPaint({
  asset: 'cover', width: 40, height: 24, repeat: 'repeat',
  transform: Matrix.rotation(Math.PI / 6)
})
const stack = new Appearance([
  new Fill({ id: 'body', paint: photo }),
  new Stroke({ id: 'edge', paint: tile, width: 8 })
])

// Load before drawing or request a redraw from an assets.watch callback.
await assets.load('cover')
function fill(ctx: CanvasRenderingContext2D, path: Path2D, bounds: DOMRect) {
  const source = paints.resolve(ctx, photo, bounds)
  if (source !== null) {
    ctx.fillStyle = source
    ctx.fill(path)
  }
}
```

### Placement

`imageFit(source, bounds, fit = 'cover', position = {x: .5, y: .5})` returns
a Matrix mapping source pixels to local coordinates. Source width and height
must be positive. The geometry clips the result. Alignment components range
from 0 (start) through 0.5 (center) to 1 (end).

| Fit | Result |
| --- | --- |
| `cover` | Uniform scale that covers the box. Alignment chooses the visible crop. |
| `contain` | Uniform scale that shows the complete image with transparent margins. |
| `stretch` | Independent horizontal and vertical scales. |
| `none` | Original pixel dimensions aligned within the box. |

- Image defaults to `bounds`. In `local` space it starts at the local origin
  at intrinsic size, independent of fit and alignment.
- Pattern defaults to `local`. Width and height specify one tile in local units.
  In `bounds` they are fractions of the geometry box, starting at its origin.
  Modes are `repeat`, `repeat-x`, `repeat-y` and `no-repeat`.
- Both expose `paint.matrix(sourceSize, bounds)` for other renderers. Apply fit
  or tile placement first, then the paint's local affine transform. Apply
  object, view and pixel ratio once at draw time. A singular result has no
  Canvas source. For zero-height lines, local patterns keep their tile size.

### Resource lifecycle

The built-in Canvas adapters accept ImageBitmap, HTMLImageElement,
HTMLCanvasElement and OffscreenCanvas. Pass `{assets}` to enable them.
`supports()` reports adapter availability. Resolution is synchronous and
returns null for missing, idle, loading or failed assets. A later successful
load can draw using the existing paint. The caller schedules redrawing.

Each context caches a borrowed CanvasPattern per asset snapshot and paint,
including the last relevant bounds. Do not mutate it. Call `assets.touch(id)`
after changing pixels. The next resolution builds a new pattern. A different
paint transform never repositions a pattern held by another consumer.
Undo restores the paint and resource ID. Use separate pixel history when
editing the underlying image. The application owns the [store](assets.md)
and decides when to unload or dispose resources.

## Custom sources

A custom paint can store an asset ID. Resolve it through [Assets](assets.md)
in the renderer. Request data outside the synchronous paint pass. Invalidate
the view when the entry changes. For procedural paint, pass frame time to
the generator rather than replacing the asset every frame.

## Extensions

Subclass `Paint`, give it a nonempty `kind`, freeze its nested data and call
`Object.freeze(this)` after initialization. The default `equals` compares
references. Override it for value equality. Keep snapshot data enumerable and
acyclic for the default Transaction comparator. Supply rendering and picking
for your custom type. Studio skips unsupported sources.

## Procedural fills

Use [ShaderPaint](shader.md) to share an effect description across fills and strokes. The example maps a versioned ID to WebGL 2 programs and compares two rendering strategies.
