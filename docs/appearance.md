# Appearance

[Palka](../README.md) · [Geometry](path.md) · [Editing and history](editing.md) · [Installation](integrations.md)

An `Appearance` describes how to paint one geometry. Iterate from bottom to top.
The renderer decides how to draw each operation and which blend modes it supports.
The module has no scene, DOM or canvas dependency.

Use `@agasyanc/palka/appearance` with the scoped npm package. The examples use
the short name. For browser import maps include `palka/appearance`, `palka/paint`, `palka/geometry`, `palka/color`
and `palka/events`. See [module dependencies](integrations.md) for `palka/shapes`.

## Build and edit a stack

```js
import { Appearance, Fill, Stroke } from 'palka/appearance'

const body = new Fill({ id: 'body', paint: '#ff8800' })
const edge = new Stroke({ id: 'edge', paint: '#fff', width: 2, dash: [5, 3] })
const base = new Appearance([body, edge])
const bold = base.update('edge', { width: 6 })

console.assert(bold.get('body') === body)
console.assert(bold.get('edge').paint === edge.paint)
console.assert(edge.width === 2)
console.assert(bold.update('edge', { width: 6 }) === bold)

const outline = new Stroke({ id: 'outline', paint: '#111', width: 10 })
const layered = bold.insert(outline, 0).move('body', 2)
for (const item of layered) {
  if (item.visible) console.log(item.kind, item.id, item.opacity)
}
```

- IDs are unique within one stack. Omit an ID to generate one with
  `crypto.randomUUID()`. Persist it when saving a document.
- Both items accept a [Paint](paint.md), including [images and patterns](paint.md#images-and-patterns), a `Color` or a Palka color string.
  Colors become `SolidPaint` values. Check `item.paint instanceof SolidPaint`
  before reading `item.paint.color`.
  Mutable colors and dash arrays are copied. Stored colors and arrays are frozen.
  Defaults are `visible: true`, `opacity: 1` (range 0–1) and `blendMode: 'normal'`.
- A fill uses `rule: 'nonzero'` or `'evenodd'`. A stroke defaults to width 1,
  butt cap, miter join, miter limit 10, empty dash pattern and dash offset 0.
  Width and dash lengths must be finite and nonnegative. Miter limit must be at least 1.
- `get(id)` returns `undefined` for a missing ID. Edits reject missing targets,
  duplicate IDs, invalid fields and invalid indices. `append(item)` adds on top.
  `insert(item, index)` accepts the end position. `move(id, index)` takes the
  final zero-based index. `remove(id)` drops one operation.
- Use `base.replace(edge.with({ cap: 'round' }))` for a typed item edit.
  Replacement preserves ID and kind. An edit copies the ordered array and
  reuses unaffected items. Lookup and array copying are linear in stack length.
  Equivalent built-in updates and moves to the same position return the original stack.

## Shapes and shared styles

A `Shape<G>` pairs any geometry with one source of paint. Its `source` is a
local `Appearance` or a document-owned `Style`. Read `shape.appearance` when
drawing. The pair is frozen. A mutable path inside it still needs its own
editing commands. The scene node owns identity, transforms and selection.

```js
import { Shape, RectGeometry, EllipseGeometry } from 'palka/shapes'
import { Style } from 'palka/appearance'
import { History, Transaction } from 'palka/history'

// Continue with base from the first example.
const style = new Style(base, 'brand')
const card = new Shape(new RectGeometry(100, 60), style)
const badge = card.withGeometry(new EllipseGeometry(30, 30))
const local = badge.withAppearance(badge.appearance.update('edge', { width: 8 }))
const history = new History()
const edit = new Transaction()
const stop = style.watch(stack => console.log(stack.get('edge').width))

const start = style.appearance
edit.begin([style])
style.appearance = start.update('edge', { width: 3 })
style.appearance = start.update('edge', { width: 7 })
edit.commit(history) // Use edit.cancel() on Escape.
console.assert(card.appearance === badge.appearance)
console.assert(local.style === null && local.appearance.get('edge').width === 8)
history.undo()
console.assert(card.appearance === base)
history.redo()
console.assert(badge.appearance.get('edge').width === 7)
stop()
```

- **Share a value** by passing the same appearance to several shapes. Replacing
  one local value leaves the others untouched.
- **Link** with `shape.withStyle(style)`. Assign a unique ID to each resource
  in a document. Save each style once and resolve its ID to the same instance
  on load. The application owns that lookup.
- **Edit locally** with `shape.withAppearance(next)`. Passing the same reference
  keeps the link. A different stack detaches the entire appearance, including
  unchanged layers. Use `shape.detach()` to keep the current look and unlink
  without an edit. These methods return a shape. Store it on the owner.
- **Record local history** on the owner. Capture `shape.source` and restore with
  `new Shape(currentGeometry, source)`. This restores the original link and
  avoids copying mutable geometry or reverting unrelated style edits.
- **Record a shared edit** on the style once, regardless of consumer count.
  Its snapshot is the immutable stack. Subscribers receive the new value on
  assignment, cancellation, Undo and Redo. Unsubscribe on removal and rebind
  on relinking. [Studio](studio.md#linked-styles) shows the full lifecycle.

For a uniform local edit, compute one result per starting stack and reuse it
across matching owners. Keep distinct stacks separate to preserve local edits.

## Animation and extensions

Use a stable owner ID and item ID for animation. For example, with a numeric
width property, `new PropertyAddress(ownerId, width, { path: ['appearance', edge.id] })`
survives reordering. Read the current stroke with `appearance.get(edge.id)`
and evaluate its width for the frame. Use a style ID for shared motion or
a shape ID for independent tracks. No write to the base stack is required.

Extend `AppearanceItem` for an application-specific operation. Freeze nested
data and the instance. The stack checks the top-level freeze only. Keep snapshot
fields enumerable and acyclic for default history comparison.

```js
import { AppearanceItem } from 'palka/appearance'

class Texture extends AppearanceItem {
  kind = 'texture'
  constructor(id, assetId) {
    super({ id })
    this.assetId = assetId
    Object.freeze(this)
  }
}
const textured = base.append(new Texture('paper', 'grain'))
const smooth = textured.replace(new Texture('paper', 'satin'))
```

## Editing cost

Run `npm run build` then `node scripts/benchmark-appearance.mjs` in the repository.
The benchmark uses 10,000 owners, four operations per stack and ten width
previews per gesture. Times below are medians over 15 gestures after three
warmups on Node 22.15.1, macOS x64. Preview is the average cost of one step
within a gesture. The script checks Redo separately.

| Strategy | Begin + commit, ms | Preview, ms | Undo, ms |
| --- | ---: | ---: | ---: |
| Mutable, copy all four records per snapshot | 50.919 | 0.172 | 13.367 |
| Mutable, snapshot only width | 3.658 | 0.084 | 0.257 |
| Immutable, update each owner by ID | 14.578 | 8.260 | 0.108 |
| Immutable, assign one result to 10,000 owners | 12.552 | 0.073 | 0.105 |

The mutable cases access a known index directly and reuse frozen colors and
dashes. A width-only snapshot covers only that field. Independent immutable
updates have a higher preview cost, especially for large heterogeneous selections.
The script also times a linked style with one history target. That case excludes
propagating the change to consumers. All measurements exclude drawing, view
notifications and UI work.
