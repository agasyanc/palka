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
