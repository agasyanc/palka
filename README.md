# Palka

Palka provides independent modules for building editors. Import the events module
from plain JavaScript, a UI component or a renderer. It has no DOM dependency.

```js
import { Watcher } from 'palka/events'

const events = new Watcher()
const disconnect = events.watch('update', redraw)
events.fire('update', changedObject)
disconnect()
```

A model can own a watcher or extend it. Values such as points and matrices need
no shared superclass. Each view manages its own subscription. Callbacks run
synchronously in subscription order. A batch coalesces repeated events, and
membership events can preserve individual payloads.

Run `npm ci` and `npm test` to build and test the public entry points.
The build emits ES modules and TypeScript declarations in
`dist/types`. For a browser app, serve the required JavaScript files and map their
public names before loading the application.

```html
<script type="importmap">
{
  "imports": {
    "palka/events": "/palka/events.js",
    "palka/geometry": "/palka/geometry.js",
    "palka/viewport": "/palka/viewport.js",
    "palka/canvas": "/palka/canvas.js",
    "palka/canvas-pipeline": "/palka/canvas-pipeline.js",
    "palka/rendering": "/palka/rendering.js",
    "palka/frame": "/palka/frame.js",
    "palka/dom": "/palka/dom.js",
    "palka/input": "/palka/input.js",
    "palka/camera": "/palka/camera.js",
    "palka/tools": "/palka/tools.js",
    "palka/gizmo": "/palka/gizmo.js",
    "palka/snapping": "/palka/snapping.js",
    "palka/color": "/palka/color.js",
    "palka/bezier": "/palka/bezier.js",
    "palka/selection": "/palka/selection.js",
    "palka/targets": "/palka/targets.js",
    "palka/interaction": "/palka/interaction.js",
    "palka/transform": "/palka/transform.js",
    "palka/preview": "/palka/preview.js",
    "palka/scene": "/palka/scene.js",
    "palka/registry": "/palka/registry.js",
    "palka/history": "/palka/history.js"
  }
}
</script>
```

## Geometry

`palka/geometry` exports Point, Line, Rectangle, Circle and Matrix. Circle accepts
independent horizontal and vertical radii. Applications choose how to render
these values or convert them into editable paths.

```js
import { Point, Rectangle } from 'palka/geometry'

const bounds = new Rectangle(0, 0, 120, 80)
const distance = bounds.a_b.distance(new Point(40, 10)) // 10
```

## Snapping and scaling

`palka/snapping` has no runtime dependencies. Use it with numeric values
such as timeline markers, opacity levels or rotation angles.

```js
import { snapValue, snapAngle } from 'palka/snapping'
import { Point, Rectangle, scaleFromDrag } from 'palka/geometry'

snapValue(4.96, [0, 5, 10], 0.1) // 5
snapAngle(44, 15) // 45 degrees
snapAngle(Math.PI / 3, Math.PI / 4) // π/4 radians

const { factor, origin } = scaleFromDrag({
  bounds: new Rectangle(0, 0, 100, 50),
  pivot: new Point(-1, 0), // fixed left edge, dragging the right edge
  delta: new Point(98, 0),
  stops: [0, -1, 1, 2],
  tolerance: 3
}) // factor (2, 1), origin (0, 25)
```

`snapValue` uses the nearest stop strictly inside the tolerance. The first
stop wins a tie. Omit tolerance for unlimited range. Empty stops leave the
value unchanged. `snapAngle` uses the same units for both arguments and
rounds halfway values toward positive infinity. A nonpositive or nonfinite
step disables snapping. Angles retain their turn count.

Pass the original bounds and total displacement in the same coordinate
space to `scaleFromDrag`. Pivot coordinates are −1, 0 or 1. Zero leaves
that axis fixed before applying `uniform`, which uses the larger absolute
factor and preserves each sign. `centered` scales around the center using
half spans. A positive tolerance enables scale snapping to factors
`[0, -1, 1]` by default. Supply a distance in drawing units, for example
`6 / zoom` for six screen pixels.

### Direction and alignment

```js
import { Point, SnapResolver, snapDirection } from 'palka/geometry'

const snap = new SnapResolver()
snap.addPoint(new Point(100, 200), 'corner')
snap.addY(0, 'baseline')
snap.addLine(Point.zero(), new Point(1, 1), 'diagonal')

const { point } = snap.snapPoint(new Point(98, 201), 6)
const drag = snapDirection(new Point(9, 10), Math.PI / 4)
const { delta, x, y, line } = snap.snapDelta([point], drag, 6)
```

Use radians for direction and the same coordinate system for all positions,
deltas and tolerances. Keep registered points fixed while reusing the resolver.
Pass the original sources and total drag on each update. Each axis aligns
independently, even across different sources. Use `addX` or `addY` with a
number for a guide or a Point for one-axis alignment with a reference point.
Equal gaps favor the nearer perpendicular reference, then insertion order.

An infinite line wins both axes if its projection is strictly closer than
either axis match. Pass a source Point as the fourth argument to `addLine`
to limit it to that instance. Matches expose `source`, `target` and optional
caller `data`. A line match also includes its origin and unit direction.
Only distances strictly below tolerance qualify.

Reuse a resolver while dragging. Large target sets build sorted indexes lazily
as queries accumulate. Call `snap.prepare()` to sort ahead of time. Adding a
target invalidates only the affected axes. Pass temporary reference points as
the fourth argument to `snapDelta`, e.g. `{ x: mirrorX, y: mirrorY }`. These
apply to one query without changing the registered targets or their indexes.
Create a new resolver when the fixed geometry changes.

## Selection

`palka/selection` loads only `palka/events`. Membership uses object identity.
Read the frozen `items` array or call `isSelected(item)` for a single lookup.
Selecting the same members in a different order keeps the original order.
A change of membership emits `change`. Selected scene nodes forward `update`.
Each selection owns its subscriptions. Call `clear()` when closing a view.

A diagram editor can keep its own shape records. Here the view subscribes to
changes and the editor notifies the selection after a geometry edit.

```js
import { Selection } from 'palka/selection'
import { Rectangle } from 'palka/geometry'

class DiagramSelection extends Selection {
  boundsOf(shape) { return shape.rect }
}
const a = { rect: new Rectangle(0, 0, 100, 100) }
const b = { rect: new Rectangle(50, 50, 100, 100) }
const selected = new DiagramSelection()
const stop = selected.watch(['change', 'update'], () => console.log(selected.world_bbox))
selected.select(a)
selected.select(b, true) // add b
a.rect.x = -20
selected.invalidate()
stop()
selected.clear()
```

With a model that publishes its own events, override `watchItem(item)` to
subscribe, call `this.invalidate()` when it changes and return an unsubscribe
function. A reactive view can subscribe once and read `items` or `revision`.
Keep stable object references across renders.

A vector editor may select the unlocked children of a group in one step.

```js
import { Selection } from 'palka/selection'

class VectorSelection extends Selection {
  accepts(node) { return !node.locked && super.accepts(node) }
  expand(node) {
    return node.children.length ? node.children.filter(child => this.accepts(child)) : [node]
  }
}
```

`expand` also applies to deselection. Override `membersChanged()` for derived
indexes needed by change listeners. After removing scene nodes, call
`cleanOrphanedItems(root)` with a root that implements `contains(item)`.
In TypeScript use `Selection<MyShape>` to specify the application's item type.

## Operation targets

`palka/targets` has no dependencies. Pass any iterable of objects or IDs.
A diagram can move boxes directly while recording the routes their move changes.

```js
import { TargetResolver } from 'palka/targets'

const move = new TargetResolver(box => [box, ...box.routes])
const { direct, affected } = move.resolve(selected.items)
transaction.begin(affected)
for (const box of direct) box.move(delta)
```

Resolve before the first edit, including effects of modifiers that can change
during the gesture. Both arrays preserve first occurrence using Set equality.
An optional second callback follows dependencies of affected items transitively.
Cycles are safe when callbacks return stable identities. A raster editor can use
`TargetResolver<BrushStroke, Tile>` with a callback returning touched tiles.

## Interactions

A controller manages one synchronous edit at a time. Use a separate controller
for each independent input stream. A slider can send numbers, a pen can send
pressure samples, and a timeline can send timestamps. The module has no imports.

```js
import { InteractionController } from 'palka/interaction'

const edits = new InteractionController()
const original = layer.opacity
edits.begin({
  update(value) { layer.opacity = value },
  commit() { saveOpacity(layer.opacity) },
  cancel() { layer.opacity = original }
})
edits.update(0.5)
edits.commit()
```

In TypeScript implement `Interaction<T>` and create an `InteractionController<T>`.
The optional `begin()` hook runs after the controller accepts the edit.
Starting another edit while active throws. A failed begin or update cancels
the same run, so cancellation must handle partial setup. Commit and cancel
detach the edit before invoking the callback, even if it throws. Idle updates
and repeated completion calls do nothing. Call `cancel()` on teardown.
The edit owns any preview, history and cleanup.

Use `DragThreshold` from `palka/interaction` to distinguish a click from a drag.
Create it once per gesture or call `reset()` on the next press. Pass the total
distance from the press in the same units as the threshold. A drag starts
strictly beyond the threshold and stays active even back at the starting point.

```js
import { DragThreshold } from 'palka/interaction'

const drag = new DragThreshold(3)
drag.update(3) // false
drag.update(4) // true
drag.update(0) // true
```

## Transform interactions

`palka/transform` separates input calculation from applying a preview. This
timeline editor shifts a clip from its initial time on each update.

```js
import { InteractionController } from 'palka/interaction'
import { TransformInteraction } from 'palka/transform'

const clip = { time: 12 }
let start
class ShiftClip extends TransformInteraction {
  calculate(pixels) { return Number.isFinite(pixels) ? pixels / 100 : undefined }
  apply(seconds) { clip.time = start + seconds }
}
const drag = new InteractionController()
drag.begin(new ShiftClip({
  begin() { start = clip.time },
  cancel() { clip.time = start },
  commit() { /* record the final time here if needed */ }
}))
drag.update(100)
drag.update(250) // 14.5 seconds
drag.cancel() // 12 seconds
```

In TypeScript extend `TransformInteraction<Input, Value>`. The supplied
`TransformSession` owns the original state, any preview and optional history.
Returning `undefined` skips an update. Zero is a valid result. The optional
`beforeFirstApply` runs once before the first accepted value and `updated`
runs after each application. Use the controller to cancel failed setup or
updates. The session's optional `dispose` runs after commit or cancellation,
including when either throws. A failed commit must handle its own recovery.

## Interactive transforms

Import `palka/preview` when you need interactive editing. Each step uses the
original frame of each target. The optional module depends on `palka/geometry`.

```js
import { TransformPreview } from 'palka/preview'
import { SceneNode } from 'palka/scene'
import { Point } from 'palka/geometry'

const node = new SceneNode()
const drag = new TransformPreview([node])
drag.translate(new Point(5, 0))
drag.translate(new Point(12, 0))
drag.commit() // x is 12
```

Use `cancel()` to restore the initial frames. A step emits `preview`, and
commit emits `update` for changed nodes. The application owns history.
For a single target use `new TransformFrame(node, initial, locks)`.
An optional matching initial transform can come from a transaction.
The optional locks control position, rotation and scale independently.
`TransformFrame.current(node)?.start` gives the original transform while active.
Pass a frame factory as the second argument to `TransformPreview` to specialize
model updates or return `undefined` to skip a target.

## History

`palka/history` imports `palka/events`. Map both names in browsers.
Use `execute` for a new command and `record` for an edit already applied.
Transactions take detached snapshots of plain data. Pass a custom equality
function to Transaction for other snapshot formats.
During an edit, `transaction.initialSnapshot(target)` returns the snapshot
taken by `begin` or `undefined` for an untracked target. Treat it and all
nested values as read-only. Undo uses the same data after commit.
The lookup is cleared when the transaction ends or starts again.

```js
import { History, Transaction } from 'palka/history'

const item = {
  x: 0,
  captureSnapshot() { return this.x },
  applySnapshot(x) { this.x = x }
}
const history = new History()
const drag = new Transaction()
drag.begin([item])
item.x = 42
drag.commit(history)
history.undo() // x is 0
history.redo() // x is 42
```

Run `node examples/history.mjs` after building to see a drag, undo and redo
using Point from the geometry module.

## Color

`palka/color` accepts numeric RGB channels, hexadecimal CSS colors and
rgb()/rgba() strings. HSL uses degrees and saturation and lightness in [0, 1].
Contrast uses opaque RGB. Composite translucent colors first.

```js
import { Color, mixColors, contrastRatio } from 'palka/color'

const paper = new Color('#fff')
const ink = new Color('#0008')
const visible = mixColors(ink, paper, ink.alpha)
console.log(visible.toHexString(), contrastRatio(visible, paper))
```

## Path commands

`palka/geometry` exports two TypeScript interfaces with no runtime dependencies.
A `PathSource` appends local coordinates to a `PathSink`. A complete contour
starts with `moveTo`. A segment can continue from the current point.
Use `closePath` for each closed subpath, including holes. The caller decides
when to start a fresh drawing, transform, fill or stroke it.

```ts
import type { PathSink, PathSource } from 'palka/geometry'

const arch: PathSource = {
  writeTo(sink: PathSink) {
    sink.moveTo(0, 0)
    sink.quadraticCurveTo(10, 20, 20, 0)
    sink.closePath()
  }
}

const outline = new Path2D()
arch.writeTo(outline)
```

A 2D context, an SVG writer or a mesh builder can consume the same commands.
Implement `moveTo`, `lineTo`, `quadraticCurveTo`, `bezierCurveTo` and `closePath`
on a custom sink. JavaScript consumers can pass matching objects directly.

## Caching geometry

`RenderCache` from `palka/rendering` stores the latest derived value for each
source in a WeakMap. Pass a numeric version reader and a builder. Advance the
version whenever a build input changes, including silent edits and previews.
Use separate caches for different representations. A failed build is retried
on the next read. Use `delete(source)` or `clear()` to discard entries.
Resources requiring explicit disposal need their own lifetime management.

```ts
import type { PathSource } from 'palka/geometry'
import { CanvasPathCache } from 'palka/canvas'

type Outline = PathSource & { revision: number }
const paths = new CanvasPathCache<Outline>(source => source.revision)
function fill(ctx: CanvasRenderingContext2D, outline: Outline) {
  ctx.fill(paths.get(outline))
}
```

Share a Canvas cache across views using the same local geometry. Keep style,
zoom and instance transforms outside it. Treat returned paths as read-only.
Use `new Path2D(paths.get(outline))` if you need to modify a copy.

## Bézier curves

`palka/bezier` uses Point from `palka/geometry`. A BezierSegment has four
points, with control points p1 and p2 between endpoints p0 and p3.
The module evaluates and splits cubic curves, computes derivatives, extrema,
curvature and approximate length and distance, and fits curves to samples.

```js
import { Point } from 'palka/geometry'
import { arcSegments, cubicPoint, splitCubic } from 'palka/bezier'

const [quarter] = arcSegments(new Point(), 100, 0, Math.PI / 2)
const midpoint = cubicPoint(quarter, 0.5)
const [left, right] = splitCubic(quarter, 0.5)
```

## Render views

Use `viewport.renderView()` once for all layers showing the same camera and
logical size. The returned object, matrix and world bounds are frozen.
Capture a new view after pan, zoom or resize. A minimap can use its own viewport.
The optional `RenderContext` and `RenderView` types come from `palka/rendering`.
A custom view may use `rect: null` to disable bounds culling.

```ts
const view = viewport.renderView()
if (view.width && view.height) {
  root.updateWorldMatrix()
  const projection = clipMatrix(view.matrix, view.width, view.height)
  geometry.render({ view, gl, projection }, root)
  overlay.render({ view, ctx: surface.beginFrame(view.matrix), surface: surface.metrics }, root)
}
```

Here `clipMatrix` comes from `palka/camera`. Each pass controls its own buffer
size and pixel density. The view matrix maps world units to logical pixels.

## Render pipeline

`palka/rendering` depends on `palka/registry` at runtime. Create a pipeline
per view or backend. It works with any node with an ordered `children` array.
An explicit `visible: false` or a failed `visible(context, node)` test skips
the entire branch. Groups without a handler still pass through to children.

```js
import { RenderPipeline } from 'palka/rendering'
import { SceneNode } from 'palka/scene'

class Shape extends SceneNode {}
const root = new SceneNode()
root.add(new Shape('circle'))
const commands = new RenderPipeline()
commands.registerDefault(Shape, {
  render(queue, node) { queue.push(node.id) }
})
const queue = []
commands.render(queue, root)
```

By default the parent draws before its children. Supply `renderNode` to take
control of a visible branch. Use `draw` to dispatch just one node and
`renderChildren` to visit its children with the same or a derived context.

```js
import { CanvasPipeline } from 'palka/canvas-pipeline'

const canvas = new CanvasPipeline({
  visible: ({ view }, node) => !node.world_bbox || view.intersects(node.world_bbox),
  opacity: (_, node) => node.opacity ?? 1
})
canvas.register(Shape, { render({ ctx }) { ctx.fillRect(0, 0, 10, 10) } })
// Given a 2D context ctx and a world-space view rectangle
queue.length = 0
root.updateWorldMatrix()
canvas.render({ ctx, view }, root)
commands.render(queue, root)
```

The optional CanvasPipeline imports palka/rendering. It saves the 2D context
after visibility checks, applies node.localMatrix and restores state even when
a handler throws. The optional opacity callback multiplies inherited alpha
per draw. Omit it if your handlers already apply opacity. A custom renderNode
runs in local coordinates. Direct draw skips this scope.

For ordered batching, extend `BatchRenderer` from `palka/scene`. Implement
`render` for single nodes, `canBatch(context, node)` for eligible leaves and
`renderBatch(context, nodes)` for runs of two or more visible siblings with
the same handler. Consume the borrowed array synchronously. Preserve paint
order and split incompatible styles inside the handler. Both `renderChildren`
and `renderSiblings(context, siblings, start, end)` support batches (end is
exclusive). Direct `render` and `draw` still dispatch the node individually.

A custom `renderNode` disables batching unless the pipeline option `canBatch`
explicitly allows bypassing it. Canvas batches share one save/restore scope
in parent coordinates. By default non-identity local matrices use
individual draws. To accept transformed leaves, implement `LocalBatch` with
`readonly batchTransforms = 'local'` and apply each matrix in `renderBatch`.
Use `forEachLocal(ctx, nodes, draw)` from `palka/canvas-pipeline` to inherit
shared styles and isolate each local transform, including on exceptions.
A per-node opacity callback still requires individual draws. Visibility and eligibility checks must be pure.

The host updates transforms once before synchronous read-only traversals
and owns frame scheduling. Refresh transforms after any intervening edits.
For an already ordered list from a spatial index, call `draw` directly for
each visible node. The pipeline does not build a display list or sort commands.

## Scene nodes and registries

`palka/scene` imports `palka/events`, `palka/geometry` and `palka/registry`. A SceneNode owns an ordered list of
children. Pass a stable string ID when loading a document. New nodes default
to a UUID in environments with crypto.randomUUID(). The children getter returns
a read-only snapshot. Use add, insertAt, remove or removeFromParent to change
membership. Moving a child unlinks it from its previous parent. Inserting an
ancestor throws before the tree changes. traverse(root) includes the root.

Direct parents receive node:add, node:move and node:remove with the node,
parent, previousParent, index and previousIndex. A missing index is -1.
Both parents see a move after the tree is consistent. The update event travels
up the tree. Pass true as the last argument to add, insertAt or remove to
suppress notifications for that operation.

### Node transforms

Use `node.translate(delta)`, `node.rotate(radians, origin?)` and
`node.scaleBy(factor, origin?)` for immediate edits. They mark the node dirty
and emit an update. No history or preview is required. Update the parent
matrices before supplying world-space displacements or pivots. Rotation
accounts for reflected parents. Scaling and orbiting use the parent axes.
Call `root.updateWorldMatrix()` before reading the resulting world coordinates.

Set `position`, `rotation` (radians) and `scale` in parent coordinates. After
editing those values mark the node's `dirtyTransform` flag and call
`root.updateWorldMatrix()` once before drawing or picking. Reparenting marks
the moved branch automatically. Override `updateLocalMatrix()` for a custom
mapping. The scene composes the result with the parent transform.

```js
import { SceneNode } from 'palka/scene'
import { Point } from 'palka/geometry'

const group = new SceneNode(), child = new SceneNode()
group.add(child)
group.position.x = 40
group.dirtyTransform = true
group.updateWorldMatrix()
const origin = child.local_to_world(Point.zero())
const local = child.world_to_local(origin)
```

For a singular transform, `world_to_local` and `world_to_local_rect` return
a copy of the input. Reading `invWorldMatrix` directly throws in that case.
Override `bbox` and optionally `visual_bbox` for geometry. World bounds are
cached until the matrix changes, an update or preview event fires, or the
host calls `invalidateBounds()`.

### Registry

`palka/registry` resolves a service by walking the object's prototype chain.
The nearest registration wins. A miss returns undefined. Registrations are
local to each registry. The release function removes only its own registration.
Use `registerDefault(type, service)` for a built-in service. At each prototype,
an explicit registration takes precedence over its default. Releasing it or
calling `unregister(type)` reveals that default again. `clear()` removes both.
The caller manages the lifetime of the services.

```js
import { SceneNode, traverse, Renderer, HitTester } from 'palka/scene'
import { Registry } from 'palka/registry'

class Card extends SceneNode {
  title = 'New card'
}

class CardRenderer extends Renderer {
  render(prefix, card) { return prefix + card.title }
}

class CardTester extends HitTester {
  test(id, card) { return id === card.id ? card : null }
}

const root = new SceneNode('root')
root.add(new Card('front'))
const testers = new Registry()
testers.register(Card, new CardTester())
const renderers = new Registry()
const release = renderers.register(Card, new CardRenderer())
for (const node of traverse(root)) {
  const renderer = renderers.resolve(node)
  if (renderer && testers.resolve(node)?.test('front', node)) {
    console.log(renderer.render('Selected ', node))
  }
}
release()
```

`Renderer<Context, Node, Output>` and `HitTester<Query, Node, Hit>` are
abstract classes from `palka/scene`. The host chooses the context, query,
traversal order and coordinate system. Output defaults to void. A tester
returns a hit (the node by default) or null. Both work with plain models.

### Scene

`Scene` from `palka/scene` takes a root node. It forwards root updates,
delegates add and remove to the root and owns the hit tester registry.
Two scenes can share a root. Call `dispose()` to stop forwarding updates and
clear the scene's hit testers. The caller owns the tree and services.

Keep a separate `Registry` on each renderer so two views can draw the same
nodes using different contexts. Install built-in handlers with
`registerDefault(Type, handler)`. Override them with `register(Type, handler)`
and call the returned function to restore the default. To share an extension,
install it on each compatible renderer.

When migrating from `scene.renderers`, move registrations to the relevant
renderer instances and remove the renderer type from the scene's type
parameters. The signature is now `Scene<Node, Root, Query>`.

```js
import { Scene, SceneNode, traverse } from 'palka/scene'

const scene = new Scene(new SceneNode('root'))
scene.add(new SceneNode('child'))
const child = scene.find(node => node.id === 'child')
const front = scene.findChild(scene.root, node => node)
const order = [...traverse(scene.root, { reverse: true })]
```

Traversal includes the root. Reverse visits the last child first and the
parent last. Both `find` and `traverse` accept `skip(node)` to prune a subtree.
`findChild` tests direct children from last to first until a test returns
a non-null result. Rendering order, coordinate systems and editing rules
belong to the host. Map `palka/registry`, `palka/geometry` and `palka/events` for browser imports.

## Transform controls

`palka/gizmo` depends on `palka/geometry`. Build a frame when the bounds or
control layout changes. The renderer and hit tester can share that frame.

```js
import { TransformGizmo, TransformGizmoHitTester, nearestHandle } from 'palka/gizmo'

const tester = new TransformGizmoHitTester()
const frame = new TransformGizmo(bounds, { rotateOffset: 8 / zoom })
const hit = tester.hitTest(frame, pointer, 5 / zoom)
const stop = nearestHandle(gradientStops, pointer, 6 / zoom)
```

Bounds, pointer, offset and tolerance use the same coordinate system.
Treat the frame and returned handles as read-only. Render the positions in
`corners`, `sides` and `rotations` with any backend. Sides accept hits along
the full edge. Corners and sides supply a normalized `pivot` for `scaleFromDrag`.
For a width-only control use `{ corners: false, sides: ['w', 'e'], rotate: false, body: false }`.
For custom controls, `nearestHandle` accepts objects with a Point-valued
`position` and returns the original object or null. Earlier entries win ties.

### Combining controls

A `Gizmo<Query, Hit>` implements `hitTest(query)` and returns a hit or
`null`. The standard 2D `GizmoQuery` contains `point`, `tolerance` and
`zoom`. Custom queries can use other coordinates, such as a timeline or ray.

```ts
import { GizmoGroup, TransformGizmo, type GizmoQuery, type TransformHit } from 'palka/gizmo'

type Query = GizmoQuery & { locked: boolean }
const controls = new GizmoGroup<Query, TransformHit | 'origin'>([
  { hitTest: q => q.point.distance(origin) <= q.tolerance ? 'origin' : null },
  { gizmo: new TransformGizmo(bounds), enabled: q => !q.locked }
])
const hit = controls.hitTest({ point, tolerance: 5 / zoom, zoom, locked })
```

Groups can contain other groups. Entries are checked in order until the
first non-null hit. Predicates run on each query that reaches their entry.
The caller owns the controls and chooses their drawing order independently.

## Tools

`palka/tools` depends on `palka/events`. A `Tool<Context>` has a unique name,
optional availability and synchronous activate/deactivate hooks. Editors own
the context, input dispatch, shortcuts, rendering and tool instances.

```js
import { Tools } from 'palka/tools'

const tools = new Tools(editor, [select, pen, hand])
const stop = tools.watch('activate', (next, previous) => redraw(next, previous))
const remove = tools.register(eyedropper)
tools.activate('pen')
const release = tools.temporary('hand')
release()
remove()
stop()
tools.dispose()
```

Call `tools.cancel()` to ask the current tool to abandon unfinished work.
The optional `cancel(context)` hook returns true only when it cancelled an
operation. Repeated calls should be safe. Cancellation preserves the active
mode and any temporary holds. Switching tools calls `deactivate(context)`,
which decides whether to commit or cancel pending work.

The constructor activates the first available tool in the supplied list.
An empty collection stays idle until activation. Registration returns a
release function for that registration only. The collection emits
`register`, `unregister`, `unavailable` and `activate`. The latter receives
the new and previous tools, either of which may be null. Removing the active
tool restores a held predecessor or falls back to the first available tool.
Temporary releases are idempotent and can unwind out of order. An explicit
choice supersedes pending releases, including a click on the held tool itself.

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

## Canvas 2D surface

The optional `CanvasRenderContext` from `palka/canvas` extends `RenderContext`
with `ctx` and `surface`. Pass `surface.metrics` from the target CanvasSurface.
It is a frozen snapshot of the last resize, initially one logical unit per
buffer pixel. Use `canvasScale(ctx.getTransform(), surface.metrics)` for the
logical scale along local X. The two buffer ratios can differ after rounding.

`palka/canvas` works with an existing Canvas 2D or OffscreenCanvas 2D context.
It has no runtime imports. Choose your own renderer and frame source.

```js
import { CanvasSurface } from 'palka/canvas'
import { observeSurface } from 'palka/dom'

const ctx = canvas.getContext('2d')
if (!ctx) throw new Error('Canvas 2D unavailable')
const surface = new CanvasSurface(ctx)
const stop = observeSurface(host, size => {
  surface.resize(size)
  view.resize(size.width, size.height)
  draw(surface.beginFrame(view.camera.matrix, '#fff'))
})
// On unmount
stop()
```

For a thumbnail use `surface.resize(size, { css: false })` to preserve responsive
styles, then `surface.beginFrame()` to draw in logical units without a camera.
Call `resize` before drawing at a custom density. Before the first resize the
pixel scale is one. A frame clears the buffer, starts a new path and resets
alpha, compositing and transform. Balance clips, shadows, filters and other
drawing state with `save()` and `restore()` in the renderer.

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
