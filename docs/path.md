# Editable contours

[Palka](../README.md) · [Geometry](data.md) · [Editing and history](editing.md)

Use `palka/path` for one open or closed contour. In a browser import map
include `palka/bezier` and `palka/geometry` too. No DOM or renderer is required.

```js
import { Path, splitSegment } from 'palka/path'
import { Point } from 'palka/geometry'

const path = new Path()
const a = path.add(new Point(0, 0))
const b = path.add(new Point(120, 0))
path.update(a.id, { outgoing: new Point(0, 80) })
path.update(b.id, { incoming: new Point(0, 80) })
const plan = splitSegment(path, 0, 0.5, 'middle')
path.apply(plan)
console.log(path.vertex(1).position) // (60, 60)
```

For direct editing, `path.split(index, t)` creates an ID and returns the
inserted vertex. Use `close()`, `open()` and `remove(id)` for structural
edits. `writeTo(sink)` emits absolute commands including a curved closing
edge. A contour with fewer than two vertices has no splittable edge.

## Parametric shapes

[Try Studio](https://agasyanc.github.io/palka/#studio) · [Compare storage in Shapes](https://agasyanc.github.io/palka/#shapes)

Use `palka/shapes` for immutable local geometry. The module needs `palka/appearance`, `palka/color`, `palka/events`, `palka/paint`, `palka/path`,
`palka/bezier` and `palka/geometry` in a [browser import map](view.md#import-map).
These examples use short imports from this checkout. For a scoped npm build
use `@agasyanc/palka/shapes` when available.

| Constructor | Local coordinates | Result of `toPath()` |
| --- | --- | --- |
| `new RectGeometry(width, height)` | From (0, 0) to (width, height) | Four corners, closed |
| `new EllipseGeometry(width, height)` | Inscribed in the same box, starting at the rightmost point | Four cubic quarters with mirrored handles, closed |
| `new LineGeometry(dx, dy)` | From (0, 0) to a signed endpoint | Two anchors, open |

Pass finite dimensions. Width and height may be zero and must be non-negative.
Keep the origin, rotation and signed scale on your object. A negative line
delta preserves the order of its endpoints even though the bounding box is normalized.

```js
import { EllipseGeometry, LineGeometry } from 'palka/shapes'
import { Point } from 'palka/geometry'

const line = new LineGeometry(-30, 10)
console.log(line.bounds.to_xywh) // [-30, 0, 30, 10]

const ellipse = new EllipseGeometry(120, 80)
const path = ellipse.toPath()
const right = path.vertex(0)
path.update(right.id, { position: new Point(140, 40) })
console.log(ellipse.bounds.width, path.bounds.width) // 120 140
```

All three implement `ShapeGeometry`. Call `writeTo(sink)` to draw or export
without constructing editable vertices. For example, in a browser:

```js
const outline = new Path2D()
ellipse.writeTo(outline)
ctx.fill(outline)
```

A sink with the optional Canvas-compatible `ellipse` method receives a native
ellipse. A basic sink and the editable path use the same four cubic Béziers.
This is an approximation. Keep the parameters if exact radii matter. For
animation, sample dimensions for each frame and convert only when the user
needs vertices. A conversion does not automatically transfer parameter tracks.

Each conversion creates an independent `Path`. Default vertex IDs are local
to that path. Pass `shape.toPath(() => crypto.randomUUID())` to choose another
ID policy. The path uses the same factory for later insertions. Keep the
converted path in the history command so redo restores the same IDs.

## Local bounds

`path.bounds` returns a frozen local rectangle, or `null` for an empty path.
One anchor has zero width and height. Curves include interior extrema and the
closing edge when closed. Unused handles at open ends have no effect.
The first read after a geometry change scans the contour. Subsequent reads
reuse the same box. Call `bounds.copy()` if you need to modify it.

For an existing model, import `pathBounds` from `palka/path` and pass a
reader with `size`, `closed` and `vertex(index)`. The helper does one pass
without copying the contour or maintaining a cache. Handle coordinates are
offsets relative to the anchor. Compute stroke expansion, world transforms
and screen-space hit tolerance separately.

## Adapting a document

- `PathReader` supplies size, closure, indexed vertices, ID lookup and
  `writeTo`. `EditablePath` adds a single atomic `apply(changes)` method.
  Applications can also plan changes without implementing mutation.
- `PathVertex` positions are local. Handles are relative to that position.
  Two absent controls produce a line. With one control present, the other
  control sits at its endpoint. The mode describes editing behavior.
  Use [moveHandle](data.md#editing-handles) to enforce it during a drag.
- `Path` returns frozen snapshots. Treat coordinates as read-only. Supply
  `{ vertices, closed, createId }` to load a contour or customize identity.
  Default IDs are local to the instance. Use a document allocator across
  sessions or replicas. Refer to vertices by ID across insertions.
- A batch can update fields, insert after an ID (null means first), remove
  a vertex or set closure. It validates changes in order before publishing
  writes. One batch advances geometryVersion at most once. Changes to order,
  closure or handle presence also advance topologyVersion. ID lookup uses
  a persistent map. Insertions and removals renumber the shifted suffix
  of the array. Use the constructor to load a large initial contour.
- `splitEdge(a, b, t, id)` only requires the positions, IDs and facing handles.
  It returns one insertion for a line or an update, insertion and update
  for a cubic. The parameter must be inside (0, 1). Validate adjacency
  against the source revision before replaying a plan on a changed document.
- To combine a split and handle drag, stage the insertion once. Update the
  draft handles from the original point on each move. Record one command
  on release. On Escape discard the draft or undo its temporary operations
  in reverse order. Keep the same inserted ID for Redo. History, conflicts,
  coordinate rounding and collaboration are owned by the application.

## Moving vertices and handles

Both functions return fields for `path.update(id, fields)`. They accept local
geometry without requiring an ID, a scene node or a document. Pass a **total
displacement** in the contour's coordinate system. They do not mutate the
input. Treat shared, unchanged offsets as read-only.

```js
import { Path, translateVertex, translateHandle } from 'palka/path'
import { Point } from 'palka/geometry'

const path = new Path()
const a = path.add(new Point(20, 40))
path.update(a.id, {
  incoming: new Point(-10, 0), outgoing: new Point(20, 0), mode: 'aligned'
})
const start = path.vertex(0)
path.update(a.id, translateVertex(start, new Point(12, 8)))
const moved = path.vertex(0)
path.update(a.id, translateHandle(moved, 'outgoing', new Point(-8, 12), {
  angleStep: Math.PI / 4
}))
```

- `translateVertex` keeps the handle offsets by default. With
  `{ keepHandlesFixed: true }` it holds their absolute positions and sets
  the mode to `free`. A missing handle remains absent.
- `translateHandle` moves one existing offset. `angleStep` is in radians
  and snaps the **resulting handle direction** about the vertex. The
  default mode comes from the vertex. Override it with `mode: 'free'`
  to detach, `'aligned'` to retain the other length or `'mirrored'` for
  symmetry. Moving a missing handle throws. A zero-length handle exists
  and can be extended. A missing opposite handle is never created.
- To move a group, take each original vertex once at press time. Resolve
  constraints on the common displacement before mapping the vertices.
  Reuse the same originals for every preview, including modifier changes.

```js
const originals = Array.from({ length: path.size }, (_, i) => path.vertex(i))
function preview(delta) {
  path.apply(originals.map(v => ({
    kind: 'update', id: v.id, fields: translateVertex(v, delta)
  })))
}
```

A batch invalidates geometry once. With independently selected controls,
give each control one owner for the gesture. A handle already following
its anchor must not receive the same displacement twice. The host chooses
how to store snapshots and commands. See the [SVG implementation](../examples/paths.js)
for one history entry per drag and cancellation that preserves Redo.

## PenTool

`PenTool` turns one press into a preview and a list of `PathChange` values.
Use one instance per active tool. It holds no document, selected contour,
renderer or history. This lets a mask editor and a motion path editor
choose different rules for continuing or closing their contours.

```js
import { Path, PenTool } from 'palka/path'
import { Point } from 'palka/geometry'

const path = new Path()
const first = path.add(new Point(20, 40))
const pen = new PenTool(3)
const position = pen.place(new Point(100, 46), first.position, true)

// Press. Supply a stable ID from your document.
pen.pointerdown(new Point(210, 90), {
  kind: 'insert', id: 'corner-2', after: first.id, position
})
// Move. Draw the preview without appending another vertex.
pen.pointerdrag(new Point(250, 96), new Point(120, 43), { shift: true })
console.log(pen.preview.outgoing) // (20, 0)
// Release. Apply the plan once, or wrap it in a document command.
path.apply(pen.pointerup())
```

- Screen positions use logical pixels. The default drag threshold is 3.
  Positions in the contour use local units. Handles are offsets from the anchor.
  `place(position, from, shift)` snaps the direction to multiples of 45° with Shift.
- An insertion with `after: null` goes at the start. A click makes a corner.
  Dragging pulls mirrored controls. Shift locks the dominant axis.
  Alt edits only the outgoing control. Each preview uses the initial vertex.
- To pull handles from an existing anchor, pass `{ kind: 'edit', vertex }`.
  Set `side` to `'incoming'` or `'outgoing'` to move one control using the vertex mode.
  Set `close: true` on the opposite endpoint of an open contour to combine
  closure and any handle update in a single plan. The host resolves hits.
- `pointerup()` consumes the plan once. `cancel()` and `deactivate()` discard it.
  If your adapter previews live changes, restore its snapshots on cancel
  and record the applied commands on release. Applying the plan again would
  duplicate the edit. End the current press before starting another one.

## Interactive editor

[Open Paths](https://agasyanc.github.io/palka/#paths) · [SVG example](../examples/paths.js)

Run `npm run build` and then `python3 -m http.server 8000` from the repository root.
Open [the local gallery](http://localhost:8000/#paths).

| Action | How |
| --- | --- |
| Draw | Choose **New path**. Click for corners or drag for curves. Shift snaps segments to 45° and pulled handles to an axis. Alt detaches the handle. |
| Draw with keys | Focus the drawing. Move the pen with arrows, hold Shift for larger steps and press Enter to place a point. |
| Finish | Click the first vertex to close, or press Escape between points to finish open. During a press Escape discards only that point. Choose **Contour** to revisit another path. |
| Move a vertex | Drag a square. Shift snaps the displacement to 45° increments. Hold Alt to keep both handles at their original positions. |
| Select with a box | Start on empty space and drag in either direction. Only anchor centers count. Shift adds and Alt subtracts. Release to keep the selection or press Escape to restore it. |
| Pan during selection | Choose **Zoom in** and hold a dragged box near an edge. **Fit path** returns to the full view. |
| Move a group | Shift-click squares to add or remove vertices, or choose **Select all vertices**. Drag a selected vertex or use the arrow buttons. **Clear group** keeps the active vertex. |
| Edit a tangent | Drag a round handle. Hold Shift for 45° increments or Alt to break alignment. |
| Insert a vertex | Click the curve or use **Split segment** at parameter 0.5 on the segment following the selected vertex. |
| Edit the closing edge | Choose **Close path**, then select the last vertex and split its segment. **Open path** removes the closing edge. |
| Move without dragging | Choose **Vertex** and **Point**. Use the direction buttons or focus the drawing and press an arrow key. Shift + arrow moves ten units. |
| Cancel a drag | Press Escape. The previous Redo stack remains available. |
| Undo or redo | Use the buttons or Ctrl/⌘ + Z and Ctrl/⌘ + Shift + Z inside the editor. |

### How the example works

- `createPathEditor()` owns the contours, a `PenTool`, an `InteractionController` and a `History`. The view keeps the selected vertex ID and the selected part. Indices only describe the current order.
- The pen draws a temporary path during a press. The first point creates a contour in history. Undoing that point also removes its contour.
- [TranslateInteraction](editing.md#translating-a-selection) measures a three-pixel threshold in screen coordinates. SVG supplies the local pointer separately, so a press near the edge of a marker preserves the grab offset. Keyboard nudges bypass the pointer threshold.
- An edit drag previews changes relative to the original vertex. On release, `history.record()` stores one command for the entire drag, including the opposite handle. Cancel restores the original fields.
- Splitting and closing use `history.execute()`. The inverse of a cubic split removes the new vertex and restores the two adjacent handles. Redo reuses the same ID.
- `path.writeTo()` feeds an SVG adapter. Wider transparent strokes provide hit targets for individual segments. A different renderer can consume the same geometry.

The SVG editor shares one vertex ID adapter between [`SelectionPress`](editing.md#click-selection)
and [`MarqueeInteraction`](editing.md) from `palka/selection`.
A plain click narrows a group. Dragging a member keeps the group together.
Shift-click toggles even the last vertex. Motion up to three screen pixels still
counts as a click. Once a drag starts, moving back to the start keeps the group
without creating an undo entry. Escape restores the original group and active point.
The SVG view converts the pointer to path coordinates on every move and after each
`AutoPanController` step. The starting corner stays fixed in path coordinates.
Changing Shift or Alt replays the last pointer against the original selection.
Only geometry edits enter history. A marquee never changes the path.

The gallery calls `mountPaths(host)` and invokes its returned cleanup function before replacing the view. This disconnects the resize observer, removes event listeners and cancels any active drag.
