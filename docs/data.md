# Data and geometry

[Palka](../README.md) · [Scene and rendering](scene.md) · [Editing](editing.md) · [View and input](view.md)

- [Events](#events)
- [Geometry](#geometry)
- [Spatial queries](#spatial-queries)
- [Color](#color)
- [Bézier curves](#bézier-curves)
- [Editing handles](#editing-handles) · [Automatic handles](#automatic-handles) · [Arc lengths](#arc-length-tables)
- [Path commands](#path-commands)
- [Snapping and scaling](#snapping-and-scaling)

## Events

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

## Geometry

`palka/geometry` exports Point, Line, Rectangle, Circle and Matrix. Circle accepts
independent horizontal and vertical radii. Applications choose how to render
these values or convert them into editable paths. For ready-made local shapes,
see [parametric geometry](path.md#parametric-shapes) in `palka/shapes`.

```js
import { Point, Rectangle } from 'palka/geometry'

const bounds = new Rectangle(0, 0, 120, 80)
const distance = bounds.a_b.distance(new Point(40, 10)) // 10
```

## Spatial queries

Use `SpatialIndex` for repeated searches over stable geometry. A whiteboard can
keep cards in paint order and query the visible area or a pointer location.

```js
import { Rectangle, SpatialIndex } from 'palka/geometry'

const cards = [
  { title: 'Draft', bounds: new Rectangle(0, 0, 80, 60) },
  { title: 'Review', bounds: new Rectangle(40, 30, 80, 60) }
]
const index = new SpatialIndex(cards, card => card.bounds)
const visible = index.query(new Rectangle(0, 0, 300, 200))
const pointer = new Rectangle(50, 40, 0, 0)
const top = index.findLast(pointer, card => card) // Review

// Reject a candidate and return a typed result for the next eligible card.
const locked = new Set([cards[1]])
const hit = index.findLast(pointer, card =>
  locked.has(card) ? null : { card, part: 'body' }) // Draft
```

`findLast(area, test)` visits intersecting candidates in reverse input order
and stops on the first result other than `null`. It returns `null` on a miss.
A segment parameter of `0` is a valid result. Use `query` to collect all
candidates in forward order. Both methods include touching points and lines.

For curves or masks, supply conservative bounds and run the precise test
inside the callback. Expand the query for pointer tolerance in the same
coordinate system. For example, with uniform zoom, divide the tolerance in
CSS pixels by the zoom factor before searching document coordinates.
Camera movement alone does not invalidate a document-space index.

Queries preserve duplicates. Bounds are copied and
items keep their identity. Rebuild after geometry, membership or order changes.
Keep the query and bounds in the same coordinate system.

For a custom shape, `index.visit(box => overlaps(box), item => draw(item))`
avoids creating a result array. A rejected box skips the whole branch, so the
test must accept any box that could contain a match. Do exact shape tests in
the item callback. Adjacent entries share bounds in a balanced hierarchy.
Queries work best when neighbours are close together. In the worst case they
visit every entry.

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

## Cubic tangents

Use `cubicTangent(segment, t)` to orient a label or arrow along a path. It
returns a unit vector pointing toward increasing Bézier parameter. Use
`cubicDerivative` when you also need the parameter-dependent magnitude.

```ts
import { Point } from 'palka/geometry'
import { cubicTangent } from 'palka/bezier'

const a = new Point(0, 0), b = new Point(3, 4)
const line = { p0: a, p1: a, p2: b, p3: b }
const forward = cubicTangent(line, 0) // Point(0.6, 0.8)
const radians = forward?.angle()
```

A collapsed endpoint handle uses the next distinct control point. An
interior stall can still have a common forward direction on both sides.
At a reversal or on a constant curve the direction is ambiguous and the
result is `null`. Parameters outside [0, 1] follow the cubic polynomial.
For distance-based motion see [direction and velocity](animation.md#direction-and-velocity).

## Editing handles

A `BezierHandles` pair describes **one anchor**. Both vectors are offsets
from that anchor in local coordinates. Convert the pointer into the same
coordinate system before subtracting the anchor. Keep the start pair for
the whole drag so switching modes is reversible.

```ts
import { Point, snapDirection } from 'palka/geometry'
import { moveHandle, type BezierHandles, type HandleMode } from 'palka/bezier'

const anchor = new Point(100, 100)
const start: BezierHandles = {
  incoming: new Point(-50, 0),
  outgoing: new Point(25, 0)
}

function preview(local: Point, alt: boolean, shift: boolean) {
  const offset = local.subtract(anchor)
  const mode: HandleMode = alt ? 'free' : 'aligned'
  const next = moveHandle(start, 'outgoing',
    shift ? snapDirection(offset, Math.PI / 4) : offset, mode)
  return {
    left: anchor.add(next.incoming),
    right: anchor.add(next.outgoing)
  }
}

preview(new Point(100, 120), false, false) // left (100, 50), right (100, 120)
```

| Mode | Opposite handle | When the dragged handle reaches the anchor |
| --- | --- | --- |
| `free` (default) | Stays in place | Stays in place |
| `aligned` | Points in the opposite direction at its original length | Keeps its last supplied offset |
| `mirrored` | Exactly negates the dragged offset | Collapses too |

`moveHandle` accepts either `incoming` or `outgoing` and returns two fresh
points. Its third argument is the new offset, not a delta from the old handle.
For a new symmetric pair use `mirrored`. A collapsed opposite handle stays
collapsed in `aligned`. If a tool should grow short handles, choose
`mirrored` based on the tool's own threshold. Decide axis locks, modifiers,
missing-node creation and undo boundaries in the editor.

## Automatic handles

`autoHandles(previous, anchor, next, options)` computes a local centripetal
Catmull–Rom tangent and converts it to cubic Bézier offsets. It weights the
two sides by neighboring chord lengths. Use one pair per anchor.

```ts
import { Point } from 'palka/geometry'
import { autoHandles, cubicPoint } from 'palka/bezier'

const anchors = [new Point(0, 0), new Point(40, 60), new Point(180, 0)]
const handles = anchors.map((anchor, i) => autoHandles(
  anchors[i - 1] ?? null, anchor, anchors[i + 1] ?? null, { tension: 0.25 }
))
const segment = {
  p0: anchors[0],
  p1: anchors[0].add(handles[0].outgoing),
  p2: anchors[1].add(handles[1].incoming),
  p3: anchors[1]
}
const middle = cubicPoint(segment, 0.5)
```

- Pass `null` at an open end. For a closed contour wrap the neighbor indices.
  A missing or coincident neighbor collapses that side. The other side uses
  one third of its chord at full strength. A reversal cancels the tangent.
- Tension ranges from 0 (full tangent, the default) to 1 (both handles at
  the anchor). Inputs must have finite coordinates and finite chord lengths.
- Recompute the moved anchor and its immediate automatic neighbors after a
  position edit. For manual editing, capture the computed pair and use
  `moveHandle`. Store the editing mode in the document if it must survive reload.
- For [motion](animation.md#spatial-motion) pass `handles[0].outgoing` and
  `handles[1].incoming` to `Motion.cubic`. Smooth geometry alone does not
  guarantee a continuous playback speed across keys.

## Arc length tables

Build an `ArcLengthTable` once for a cubic when placing many points, dashes
or labels along it. The table snapshots the four control points. Create a
new table after editing the geometry.

```ts
import { Point } from 'palka/geometry'
import { ArcLengthTable } from 'palka/bezier'

const arc = new ArcLengthTable({
  p0: new Point(0, 0),   p1: new Point(0, 100),
  p2: new Point(100, 100), p3: new Point(100, 0)
})
const distances = [0, 0.25, 0.5, 0.75, 1].map(f => f * arc.length)
const markers = distances.map(d => arc.pointAt(d))
const t = arc.parameterAt(arc.length / 2) // 0.5 on this symmetric curve
markers[2] // Point(50, 75)
```

- `length` is the estimated total distance in the input coordinate system.
  Both lookup methods accept **absolute distances**. Multiply a fraction by
  `length` first. Values outside the curve clamp to the nearest end.
- `parameterAt(distance)` returns a Bézier parameter for use with
  `cubicPoint`, `cubicDerivative` or `splitCubic`. For a point with zero
  length it returns 0. `pointAt(distance)` returns a fresh point.
- The table adaptively integrates speed and stores parameter, length and
  speed samples. Each lookup searches those samples and solves a local cubic
  without integrating the path again. Distances are numerical approximations.
  Equal arc lengths can have different straight-line distances across bends.

Use [spatial motion](animation.md#spatial-motion) to share this lookup
between animation frames.

## Path commands

`palka/geometry` exports two TypeScript interfaces with no runtime dependencies.
A `PathSource` appends local coordinates to a `PathSink`. A complete contour
starts with `moveTo`. A segment can continue from the current point.
Use `closePath` for each closed subpath, including holes. The caller decides
when to start a fresh drawing, transform, fill or stroke it.
A sink may optionally support the Canvas `ellipse` command. Producers should
emit cubic curves when it is absent.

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

## Moving and resizing rectangles

Use `moveRect` for a floating inspector or a minimap window. Use `resizeRect`
for crop boxes, timelines and resizable panels. Both return a new Rectangle.
Pass the original rectangle and total displacement since pointer down on
every update, including when a modifier changes.

```js
import { Rectangle, moveRect, resizeRect } from 'palka/geometry'

const bounds = new Rectangle(0, 0, 1000, 800)
const rect = new Rectangle(100, 100, 400, 200)
const delta = { x: 40, y: 0 }

const moved = moveRect({ rect, bounds, delta })
const preview = resizeRect({
  rect, bounds, delta, handle: 'bottom-right',
  minWidth: 260, minHeight: 80, centered: true, uniform: true
})
// preview.to_xywh is [60, 80, 480, 240]
```

- Use one coordinate system throughout. For HTML panels use logical CSS pixels.
  For scene objects use world units. Omit bounds to allow unrestricted travel.
- Handles are top, right, bottom, left and the four combinations such as
  top-left. The opposite edge or corner stays fixed. Set centered to grow
  equally on both sides. A proportional side drag centers the other axis.
- Uniform mode follows the larger relative change, preferring horizontal
  on a tie. A rectangle with a zero dimension has no aspect ratio and
  resizes freely. Sizes stop at zero without flipping. Use scaleFromDrag
  directly for signed transformations of artwork.
- Bounds and maxWidth or maxHeight take precedence over a conflicting minimum.
  Movement keeps the original size and aligns oversized axes to the start.
- Optional snapping belongs before the rectangle calculation. For movement,
  pass the delta returned by SnapResolver.snapDelta. Display guides only
  for matches that remain aligned after clamping.
