# Editing

[Palka](../README.md) · [Data and geometry](data.md) · [Scene and rendering](scene.md) · [View and input](view.md)

- [Tools](#tools)
- [Move tool](#move-tool)
- [Selection](#selection)
- [Click selection](#click-selection)
- [Marquee selection](#marquee-selection)
- [Operation targets](#operation-targets)
- [Interactions](#interactions)
- [Transform interactions](#transform-interactions)
- [Translating a selection](#translating-a-selection)
- [Interactive transforms](#interactive-transforms)
- [Transform controls](#transform-controls)
- [History](#history)

## Tools

`palka/tools` depends on `palka/events` and `palka/geometry`. A `Tool<Context>` has a unique name,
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

Call `dispose()` when the editor closes. If the tool's `deactivate` throws,
the error reaches the caller after the registry clears its tools, active
and previous modes, and temporary holds. Repeated disposal and late releases
have no effect. Each tool remains responsible for cleaning up its own resources.

The constructor activates the first available tool in the supplied list.
An empty collection stays idle until activation. Registration returns a
release function for that registration only. The collection emits
`register`, `unregister`, `unavailable` and `activate`. The latter receives
the new and previous tools, either of which may be null. Removing the active
tool restores a held predecessor or falls back to the first available tool.
Temporary releases are idempotent and can unwind out of order. An explicit
choice supersedes pending releases, including a click on the held tool itself.

### Move tool

Use `MoveTool` when a press can change selection before a drag. The host chooses
one plan per press, captures the pointer and supplies input in its own coordinates.
The [Paths example](../examples/paths.js) uses SVG vertices and handles.
A timeline could pass time and track number instead.

```js
import { MoveTool } from 'palka/tools'
import { TranslateInteraction } from 'palka/transform'

const move = new MoveTool()
function press(input, id) {
  move.pointerdown(input, {
    selection: { selection, target: id, preserveGroup: true,
      mode: input.shift ? 'toggle' : 'replace' },
    create(start) {
      const edit = documentModel.beginMove(selection.items)
      return new TranslateInteraction({
        start: start.pointer, threshold: 3,
        apply: delta => edit.preview(delta),
        commit: () => edit.commit(),
        cancel: () => edit.cancel()
      })
    }
  })
}
```

Here `selection` implements [click selection](#click-selection). The application
supplies `documentModel.beginMove` and owns undo. The factory sees the updated
selection and returns an unstarted interaction. Omit `create` for click-only
selection. Omit `selection` for a control or a [marquee](#marquee-selection).
Send each change to `pointerdrag(input)`, including updates from AutoPan or
modifiers. `current` exposes the interaction and `lastInput` the latest sample.

Call `pointerup()` once, optionally passing a final unprocessed input. The tool
reads `dragging` before commit and returns `{ dragged }`, or null when idle.
Keep `dragging` true after crossing the threshold even if the pointer returns.
For edits without this flag, the second argument supplies a fallback (default
false). On Escape or lost capture call `cancel()`. Deactivation also cancels.
Cancellation restores the interaction before the previous selection. A failed
commit must roll back its own document changes. A second press while active throws.

### Shape tool

[Try Shapes in the gallery](https://agasyanc.github.io/palka/#shapes) · [SVG example](../examples/shapes.js) · [Shape geometry and conversion](path.md#parametric-shapes)

`ShapeTool<T>` turns a press and a drag into a normalized world rectangle.
Its factory receives these bounds and returns a preview. Keep the factory
pure. A renderer can display that value on Canvas, SVG or WebGL.

```js
import { ShapeTool } from 'palka/tools'
import { Circle } from 'palka/geometry'

const box = new ShapeTool('rectangle', bounds => bounds)
const ellipse = new ShapeTool('ellipse', r =>
  new Circle(r.center.x, r.center.y, r.width / 2, r.height / 2))
const outline = new ShapeTool('polygon', r => ({
  closed: true, vertices: [r.a, r.b, r.c, r.d]
}))

ellipse.pointerdown({ screenX: 20, screenY: 10, worldX: 10, worldY: 5 })
ellipse.pointerdrag({ screenX: 80, screenY: 50, worldX: 40, worldY: 25 })
ellipse.setConstraints(true, true) // equal sides, from center
const preview = ellipse.preview
const parametric = ellipse.pointerup() // the same Circle, now owned by the caller
```

- Map Shift and Alt to `setConstraints(equal, centered)` on press and on
  modifier changes. Each change uses the original endpoints. Equal sides
  use the larger distance and a positive direction for a zero component.
- The default click creates a centered 100-unit shape. Configure
  `{ clickSize: 24, threshold: 3 }` as the third argument. The default drag
  threshold is four logical screen pixels, independent of zoom and DPI.
- Snap world coordinates in the host. Keep screen coordinates unchanged.
  While `dragging`, [auto-pan](view.md#auto-pan-during-a-drag) can replay
  `pointerdrag` at the same pixel with a new world position.
- On release, consume the displayed preview once. Send a final
  `pointerdrag` first if the release supplies a new endpoint. Store the
  parameters for later editing or convert them into a local editable path
  in one history command. Convert expensive outlines only on release.
- Call `cancel()` on Escape or pointer cancellation. A late `pointerup()`
  returns `null`. Switching tools via `Tools` also clears the constraints.

## Selection

`palka/selection` loads `palka/events` and `palka/geometry`. Membership uses object identity.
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

## Click selection

Use `SelectionPress` from `palka/selection` alongside a drag interaction.
A press changes membership. The interaction owns the threshold, geometry
and history. Capture its `dragging` flag **before** committing, after applying
the final pointer sample. A drag that returns to the start is still a drag.

```js
import { SelectionPress } from 'palka/selection'

function pressVertex(selection, target, shift, drag) {
  const press = new SelectionPress({
    selection, target, mode: shift ? 'toggle' : 'replace', preserveGroup: true
  })
  press.begin() // collect translation targets after this call
  drag.begin()
  return {
    move(input) { drag.update(input) },
    release(input) {
      drag.update(input)
      const dragged = drag.dragging
      drag.commit()
      press.finish({ dragged })
    },
    cancel() {
      drag.cancel()
      press.cancel()
    }
  }
}
```

| Mode | On press | On release without a drag |
| --- | --- | --- |
| `replace` (default) | Select only the target. With `preserveGroup`, keep an already selected group. | Narrow the preserved group to the target. |
| `add` | Include the target. | Keep the result. |
| `toggle` | Include a new target or keep an existing one for dragging. | Remove a previously selected target. |
| `subtract` | Keep the selection. | Remove the target if selected. |

Choose the mode once on press. Modifier changes during movement can then
control snapping independently. Cancel the drag first, then cancel the press
to restore any membership changed on press. A deferred click needs no copy
of the group. Use a Palka `Selection` or adapt `items`, `isSelected(item)`,
`select(itemOrItems, additive?)` and `deselect(item)`. The adapter owns
identity and expansion, so one segment can represent two selected endpoints.
Use stable IDs if a preview can replace document objects. For empty space
use [MarqueeInteraction](#marquee-selection).

## Marquee selection

`MarqueeInteraction` in `palka/selection` tracks a rectangle and combines the
hits with the selection captured by `begin()`. It accepts a Palka selection
or an adapter exposing `items` and `select(items)`. The adapter may use
stable IDs, vertices, scene objects or keyframes. Its select method replaces
the membership. Supply unique results for the default replace mode.

```js
import { Point } from 'palka/geometry'
import { Selection, MarqueeInteraction } from 'palka/selection'
import { InteractionController } from 'palka/interaction'

const points = [new Point(10, 10), new Point(50, 20)]
const selection = new Selection()
selection.select(points[1])
const drag = new InteractionController()
const box = new MarqueeInteraction({
  start: new Point(0, 0),
  selection,
  threshold: 3,
  hitTest: rect => points.filter(p => rect.contains(p)),
  mode: input => input.alt ? 'subtract' : input.shift ? 'add' : 'replace'
})
drag.begin(box)
drag.update({ pointer: new Point(30, 30), shift: true }) // both points
drag.update({ pointer: new Point(30, 30) }) // first point only
drag.cancel() // restores the second point
```

- The default mode replaces the selection. Shift adds to it. An optional
  `mode(input)` maps input to `replace`, `add`, `subtract` or `toggle`.
  Each update uses the original membership. Replaying a frame cannot
  toggle an item twice. The host chooses how to handle Alt, hit tolerance,
  containment, crossing and which objects are eligible.
- Pass the press and updates in the same document coordinates. Draw
  `box.rect` in any renderer. The rectangle normalizes negative directions.
  It is null before movement and after commit or cancellation. A plain click
  leaves membership alone. To clear on press, clear after `drag.begin(box)`
  so Escape can still restore the initial selection.
- The default threshold is zero. For a zoomable editor set a logical pixel
  threshold and pass `screenDistance(delta, input)` returning the distance
  from the original screen press. Once `box.dragging` is true the gesture
  continues even when the pointer returns to the origin.
- Replay the latest input on modifier changes. During [AutoPan](view.md),
  recompute the document pointer after moving the camera. Keep the start
  fixed. Pass the release position before commit. Stop scrolling on
  release, cancellation or teardown. No document history is required.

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

## Translating a selection

Use `TranslateInteraction` from `palka/transform` for one drag of a vertex,
a handle or a collection of objects. Start and pointer must share a coordinate
system. Apply the **total** displacement to the initial positions on every
sample. This avoids drift when the pointer returns or a modifier changes.

```js
import { Point, snapDirection } from 'palka/geometry'
import { InteractionController } from 'palka/interaction'
import { TranslateInteraction } from 'palka/transform'

const object = { position: new Point(100, 50) }
const initial = object.position.copy()
const drag = new InteractionController()
const zoom = 2
const move = new TranslateInteraction({
  start: new Point(12, 8),
  threshold: 3,
  screenDistance: delta => delta.length() * zoom,
  constrain: (delta, input) => input.shift ? snapDirection(delta, Math.PI / 4) : delta,
  snap: (delta, input) => input.alt ? delta : delta.rounded(),
  apply(delta) { object.position = initial.add(delta) },
  commit() { /* record a change here if the position changed */ },
  cancel() { object.position = initial }
})
drag.begin(move)
drag.update({ pointer: new Point(36, 15), shift: true }) // position (125, 50)
drag.update({ pointer: new Point(36, 15), shift: false }) // position (124, 57)
drag.cancel() // position (100, 50)
```

- The threshold defaults to 3 in pointer units. Movement must exceed it once per gesture.
  Pass `threshold: 0` for keyboard steps. A press without movement still
  finishes the session, so only record a real change.
- With a moving camera, pass screen distance from the press as an extra input
  field and read it in `screenDistance(delta, input)`. Use logical pixels,
  independent of device density. Once `move.dragging` is true, AutoPan can
  resend the same screen position with a fresh world pointer. A return to
  the origin is a valid update. Send the final position before committing.
- The first accepted sample runs `beforeFirstApply` once. Prepare clones
  or other structural edits there. Each accepted sample then runs
  `constrain → snap → apply → updated`. All three displacement callbacks
  receive the input, including application-specific fields. The editor
  chooses what Shift and Alt mean. For handles, constrain the direction
  from the vertex to the handle before applying the edit.
- Use `InteractionController.cancel()` on Escape or teardown. Restore the
  preview and any provisional copies in `cancel`. Release guides and caches
  in `dispose`. See [Editable contours](path.md) for document adapters.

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

## Transform controls

`palka/gizmo` depends on `palka/geometry` and `palka/hit`. Build a frame when the bounds or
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

### Picking across controls and content

`palka/hit` has no runtime dependencies. A `HitTest<Query, Hit>` implements
`hitTest(query)` and returns a hit or `null`. The first hit wins, including
an ID of zero. Nest groups to give an overlay priority over document content.
Use `{ source, enabled }` to skip a source. Existing `GizmoGroup` callers can
keep using `{ gizmo, enabled }`. Browser import maps for `palka/gizmo` need
both `palka/hit` and `palka/geometry`.

```ts
import { HitGroup } from 'palka/hit'

type Curve = { kind: 'curve', id: string, t: number, locked: boolean }
type Hit = Curve | { kind: 'lock', id: string }
type Query = { shift: boolean, geometry(): Curve | null }

const picking = new HitGroup<Query, Hit>([
  {
    enabled: q => !q.shift,
    source: { hitTest(q) {
      const curve = q.geometry()
      return curve?.locked ? { kind: 'lock', id: curve.id } : null
    } }
  },
  { hitTest: q => q.geometry() }
])

function pick(shift: boolean, search: () => Curve | null) {
  let cached: Curve | null | undefined
  return picking.hitTest({
    shift,
    geometry() {
      if (cached === undefined) cached = search()
      return cached
    }
  })
}
```

Build the group once per view and create the query once per event. The
group passes the same query to every source it reaches. The example caches
both a hit and a miss. Share a search only for identical coordinates,
tolerance, modifiers and editing context. Start a fresh query after any
change to geometry or transforms, including camera motion during AutoPan.
Keep tests observational. The tool can capture `t` when a press starts a drag.

Use group order for priority between layers. Within a layer choose the
nearest handle, frontmost shape or nearest ray intersection as appropriate.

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

### One synchronous edit

Use `run` for a button or shortcut. List every model the edit may change,
including dependent handles. Reuse the same transaction between edits.

```js
const edit = new Transaction()
edit.run(history, [item], () => { item.x += 10 })
history.undo()
```

An unchanged edit returns `null` and keeps redo available. If the callback or
final snapshot fails, Palka restores the tracked models and releases the
snapshots. Recording is the handoff to history. An error from a history
listener can happen after insertion, so it does not trigger a second rollback.

Finish asynchronous work before calling `run`. A returned promise is rejected
as a programming error and Palka cannot cancel work scheduled after an await.
For pointer gestures use `begin`, `commit` and `cancel`. Calling `run` on an
active transaction throws and leaves that gesture intact.

During `run`, the same transaction rejects `begin`, `run`, `commit`, `cancel`,
`discard` and `createChangeCommand`. This includes snapshot and history callbacks.
If the edit catches the error, it can continue using its original snapshots.
If the error escapes the edit, the transaction rolls back. Outside `run`,
calling `begin` again replaces the manual preview snapshots without undoing
the previous changes. Call `cancel` first to restore the previous values.

### Combine already applied edits

Pass `null` instead of a history to collect a change for a larger operation.
Record the result once. The caller owns rollback between independent edits.

```js
import { MacroCommand } from 'palka/history'

const move = edit.run(null, [item], () => { item.x += 5 })
const align = edit.run(null, [item], () => { item.x = Math.round(item.x / 10) * 10 })
const entry = MacroCommand.combine([move, align])
if (entry) history.record(entry)
```

`combine` skips nulls, preserves a single command and constructs a macro for
two or more commands. Undo runs in reverse order. Call it on a subclass to
retain custom group behavior.
