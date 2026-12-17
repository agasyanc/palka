# Versioned serialization

[Board model](../examples/board.js) · [Two replicas](../examples/board.mjs) · [Run Board](https://agasyanc.github.io/palka/#board)

Use `palka/serialization` to map application classes to plain records. One serializer can serve a whole format. Give each editor or independently configured plugin host its own instance. This module has no browser dependency.

Try [Save and Open in Studio](studio.md#save-and-open-a-drawing). The [browser tests](../test/browser/studio-files.mjs) open a downloaded file in a new browser context and compare a second download with the original.

## A first codec

```js
import { Codec, Serializer } from 'palka/serialization'

class Label {
  constructor(text) { this.text = text }
}

class LabelCodec extends Codec {
  type = 'drawing.label'
  version = 2

  encode(label) {
    return { text: label.text }
  }

  decode(data) {
    if (typeof data?.text !== 'string') throw new TypeError('Expected label text')
    return new Label(data.text)
  }
}

const io = new Serializer()
const unregister = io.register(Label, new LabelCodec())
io.migrate('drawing.label', 1, data => {
  if (typeof data !== 'string') throw new TypeError('Expected a v1 string')
  return { text: data }
})

const old = { type: 'drawing.label', version: 1, data: 'North' }
const label = io.decode(old, Label)
const json = JSON.stringify(io.encode(label))
const restored = io.decode(JSON.parse(json), Label)
```

The current writer produces this record.

```json
{"type":"drawing.label","version":2,"data":{"text":"North"}}
```

TypeScript codecs extend `Codec<Label>`. Their encoder returns a `SerializedValue` and their decoder accepts `unknown`. Passing the expected class to `decode(record, Label)` checks the registration before migration and infers the result type. Without an expected class the result type is `object`.

## Registration and upgrades

- Choose a stable, namespaced type ID. Class names can change during bundling. Encoding requires the exact registered prototype. Register subclasses separately to avoid silently dropping plugin fields.
- Duplicate classes, type IDs and migration steps are errors. Call `unregister()` on plugin teardown. It removes both lookups and all migration steps for that registration. Calling a stale release function leaves a replacement intact.
- Use positive, safe integer versions per type. Each step upgrades only the payload from version N to N + 1. Register the codec first. Steps can be registered in any order. Keep steps pure and validate old fields before using them.
- Unknown types, future versions and missing steps throw `UnsupportedRecordError`. Keep the original file and finish decoding before replacing a live document. Opt into [preservation](#preserving-unknown-data) at the document boundary.
- The serializer checks the header and the decoded class. Codecs own payload validation, resource limits and JSON compatibility, including finite numbers. Pass plain data and trusted, synchronous adapters. Only serialize fields that belong to the document.

## Nested values

Use the context passed to each method to dispatch a nested record. For example, register this class alongside Label.

```js
class Caption {
  constructor(label) { this.label = label }
}

io.register(Caption, {
  type: 'drawing.caption',
  version: 1,
  encode(caption, context) {
    return context.encode(caption.label)
  },
  decode(data, context) {
    return new Caption(context.decode(data, Label))
  }
})
```

Each nested record carries its own schema version. For a large homogeneous array such as stroke points, encode the array directly in its owner's codec. Repeated inline values decode to independent instances. Avoid recursive encoding of parent links, listeners and caches.

## Shared objects

Use `context.encode(value)` for a local value and `context.ref(value)` for an object with an identity. A TypeScript `Reference` is a plain JSON pair such as `{"space":"style","id":"reflection"}`. The space defines where IDs must be unique. For example, groups and figures can both use `node`, while a style can have the same ID in `style`. Assign IDs when creating objects. Preserve them on load and allocate fresh IDs for independent copies.

Here is a complete example. A swatch has two users and one serialized record.

```js
import { Serializer, EncodeContext, DecodeContext } from 'palka/serialization'

class Swatch {
  constructor(id, color) { this.id = id; this.color = color }
}

const format = new Serializer()
format.register(Swatch, {
  type: 'drawing.swatch',
  version: 1,
  space: 'swatch',
  id: value => value.id,
  encode: value => value.color,
  decode(color, context) {
    if (typeof color !== 'string' || !context.reference) throw Error('Invalid swatch')
    return new Swatch(context.reference.id, color)
  }
})

const ink = new Swatch('ink', '#252644')
const write = new EncodeContext(format)
const fills = [write.ref(ink), write.ref(ink)]
const file = JSON.stringify({ fills, records: write.records })

const input = JSON.parse(file)
const read = new DecodeContext(format, input.records)
const [a, b] = input.fills.map(ref => read.resolve(ref, Swatch))
console.assert(a === b && a.id === 'ink')
```

- Create fresh contexts per operation. Keep the registry and model stable throughout the operation. Read `records` once after collecting all roots. It returns a shallow array snapshot. Plain `Serializer.encode()` rejects nested references because its return value has no table.
- Declare both `space` and `id(value)` for referenceable classes. Each must produce a nonempty string without surrounding whitespace. Reusing an object writes it once. Two objects claiming one key fail. Each row contains `space`, `id`, `type`, `version` and `data`.
- The reader indexes all keys and rejects duplicates up front. It migrates and constructs reachable rows on first use. Resolving a reference checks the expected class even on cache hits. The decoded ID must match the key. During inline decoding `context.reference` is undefined. After a nested call it returns to the caller's key.
- Keep ordering in roots or child lists. Table order has no meaning. Missing references, wrong spaces and dependency cycles throw. Rebuild parent links from children. Discard failed contexts. Limit nesting depth in your format because codecs call each other synchronously. Unused rows are not automatically carried into a new write.

### Studio round trip

The [Studio adapter](../examples/studio/serialization.js) stores a figure's local appearance inline or calls `context.ref(shape.style)`. Both highlights point to the same style. Fill IDs like `body` remain local. Try this from the repository root after `npm run build` with `node --input-type=module`.

```js
import { cameraArtwork, studioModel } from './examples/studio/model.js'
import { encodeFigures, decodeFigures } from './examples/studio/serialization.js'

const file = JSON.parse(JSON.stringify(encodeFigures(cameraArtwork())))
file.records.reverse()
const nodes = decodeFigures(file)
const model = studioModel(nodes)
const [first, second] = nodes.filter(node => node.shape.style)
console.assert(first.shape.style === second.shape.style)
model.selection.select([first])
model.recolor('#123456', true)
console.assert(second.color === '#123456')
model.history.undo()
model.history.redo()
model.scene.dispose()
```

History starts empty after opening. The [style tests](../test/references.test.mjs) also detach one highlight and restore the link by undoing the edit.

### Nested Studio groups

Pass the ordered top-level children to `encodeFigures`. Both figures and groups use the `node` space. A `studio.group` v1 payload contains an ordered `children` list of node references and a local `transform`. The top-level `roots` list controls the outer paint order. Reordering the record table leaves both lists intact. Existing `studio.figure` v1 records still open without migration.

```js
import { studioModel, Group } from './examples/studio/model.js'
import { encodeFigures, decodeFigures } from './examples/studio/serialization.js'

const source = studioModel()
const [a, b, c] = source.scene.root.children
source.selection.select([a, b])
source.group()
source.rotate(0.3)
source.selection.select(c, true)
source.group()

const file = JSON.parse(JSON.stringify(encodeFigures(source.scene.root.children)))
file.records.reverse()
const reopened = studioModel(decodeFigures(file))
reopened.scene.root.updateWorldMatrix()
const outer = reopened.scene.root.children[0]
console.assert(outer instanceof Group && outer.children[0] instanceof Group)
console.assert(outer.children[0].children[0].id === a.id)
reopened.selection.select(outer)
reopened.ungroup()
reopened.history.undo()
console.assert(reopened.scene.root.children[0] === outer)
reopened.history.redo()
source.scene.dispose()
reopened.scene.dispose()
```

Each transform stores six finite numbers in the order `[x, y, scaleX, scaleY, rotationRadians, shear]`. Signed scales and shear preserve reflections and nonuniform scaling. The reader reconnects parents through `Group.add`. Call `root.updateWorldMatrix()` before querying world coordinates directly. World matrices, bounds, listeners and parent pointers are derived at runtime.

Each reachable node has a single place in the hierarchy. A duplicate child, two parents, a root also listed as a child, a cycle or a missing node fails the load. The ID `root` belongs to the runtime scene. Styles can span multiple branches. The [Studio tests](../test/studio.test.mjs) compare world matrices after opening, ungrouping twice, undoing and redoing.

### Editable Studio paths

For a figure with `kind: "path"`, the adapter writes an inline `studio.path` v1 record in the figure's `path` field. Other geometry kinds keep their existing `size` field. Each figure owns its editable contour, so two figures can both have a vertex named `v1` and still change independently. A shared style continues to use a reference.

The payload stores a boolean `closed` and an ordered `vertices` array. Each vertex contains the following fields.

| Field | Meaning |
| --- | --- |
| `id` | Stable, nonempty string unique within this contour |
| `position` | Local anchor coordinates `[x, y]` |
| `incoming`, `outgoing` | Anchor-relative offsets `[dx, dy]` or `null` for a missing handle. A zero offset is a present handle. |
| `mode` | `free`, `aligned` or `mirrored` |

Closing connects the last vertex to the first without repeating its ID. Open contours retain endpoint handles even when the editor hides them. The reader rebuilds a [Path](path.md) with its own ID index and bounds cache. A custom ID generator is runtime behavior. The reopened path uses the default generator, which skips existing IDs.

```js
import { EllipseGeometry } from 'palka/shapes'
import { Figure } from './examples/studio/model.js'
import { encodeFigures, decodeFigures } from './examples/studio/serialization.js'

const contour = new EllipseGeometry(120, 80).toPath()
const figure = new Figure(contour, '#7154db')
const json = JSON.stringify(encodeFigures([figure]))
const [copy] = decodeFigures(JSON.parse(json))
const first = contour.vertex(0)
console.assert(copy.path.closed && copy.path.indexOf(first.id) === 0)
console.assert(copy.path.vertex(0).outgoing.equals(first.outgoing))
const added = copy.path.split(copy.path.size - 1, 0.5)
console.assert(copy.path.indexOf(added.id) === 4 && contour.size === 4)
```

This example edits a detached copy. For a live Studio document use Nodes so each drag has one history entry. The [gesture tests](../test/studio.test.mjs) cover cancel, handle and anchor edits, Undo, Redo and a second JSON round trip.

### Studio gradients

Fills and strokes accept either the existing `color` array for solid colors or an inline versioned `paint` record. The same encoding applies to local appearances and shared styles. Bitmap sources use the document adapter below. Shader paints remain outside this format.

| Record type (v1) | Geometry |
| --- | --- |
| `studio.linear` | `start`, `end` |
| `studio.radial` | `center`, `focal`, `radius` |
| `studio.conic` | `center`, `angle` in radians |

Points use `{x, y}`. Each gradient stores its coordinate space (`bounds` or `local`), its own affine matrix `[a, b, c, d, tx, ty]` and its stops in author order. Each stop has a stable `id` within the gradient, an `offset` in [0, 1] and a numeric `color` array `[r, g, b, alpha]`. Keeping the original array preserves the order of coincident stops and the identity of stops that cross. Use `orderedStops()` for drawing.

The reader restores the original invertible matrix independently of the object transform. The [Canvas adapter](paint.md) can render linear gradients with shear or unequal scales. Its native radial and conic gradients require a similarity transform, which can include reflection. The file preserves matrices even when Canvas cannot render them.

Try a shared edit after reopening a drawing.

```js
import { LinearGradient } from 'palka/paint'
import { RectGeometry } from 'palka/shapes'
import { Figure, studioModel } from './examples/studio/model.js'
import { encodeFigures, decodeFigures } from './examples/studio/serialization.js'

const paint = new LinearGradient({
  start: {x: 0, y: 0}, end: {x: 1, y: 0},
  stops: [
    {id: 'sky', offset: 0, color: '#7154db'},
    {id: 'sun', offset: 1, color: '#ffba37'}
  ]
})
const box = new RectGeometry(80, 60)
const source = studioModel([new Figure(box, paint), new Figure(box, paint, 100)])
source.selection.select([...source.scene.root.children])
source.link()
const json = JSON.stringify(encodeFigures(source.scene.root.children))
const model = studioModel(decodeFigures(JSON.parse(json)))
const [a, b] = model.scene.root.children
model.selection.select(a)
const original = a.appearance.get('body').paint
model.recolor(original.updateStop('sun', {offset: 0.75}), true)
console.assert(b.appearance.get('body').paint.getStop('sun').offset === 0.75)
model.history.undo()
console.assert(b.appearance.get('body').paint === original)
model.history.redo()
source.scene.dispose()
model.scene.dispose()
```

The [gradient tests](../test/studio-gradients.test.mjs) also exercise local overrides, reloading after a shared edit and rejection of missing or duplicate stop IDs.

### Studio images and patterns

Use [encodeStudio and decodeStudio](../examples/studio/document.js) for complete drawings with bitmap resources. The lower-level `encodeFigures` and `decodeFigures` handle geometry, styles and paint IDs only. A `studio.image` v1 record keeps its asset ID, fit and alignment. A `studio.pattern` v1 record keeps its asset ID, tile dimensions and repetition. Both retain the paint coordinate space and matrix.

The file adds an `assets` array alongside `roots` and `records`. Each ID occurs once, even when fills, strokes and linked styles use the same source. The order of the array has no meaning.

| Source kind | Stored fields besides ID and kind | Behavior on load |
| --- | --- | --- |
| `embedded` | `mime`, `base64` | Decode original bytes on demand with `createImageBitmap` for PNG, JPEG, WebP or AVIF |
| `external` | `url` | Pass the unchanged locator to an explicit host loader |
| `missing` | None | Retain the paint and its ID for later repair |

Opening creates one [Assets](assets.md) store with idle entries. Files without a manifest still open. A referenced ID without a source becomes a missing entry. Duplicate source IDs are rejected. Saving never calls a loader. It preserves declared sources, including failed, unloaded and unused entries. Versions of decoded pixels, promises, errors and GPU objects stay outside the file.

Try this offline round trip in Node after building the package.

```js
import { ImagePaint, PatternPaint } from 'palka/paint'
import { RectGeometry } from 'palka/shapes'
import { Figure, studioModel } from './examples/studio/model.js'
import { encodeStudio, decodeStudio } from './examples/studio/document.js'

const asset = 'paper'
const box = new RectGeometry(100, 80)
const nodes = [
  new Figure(box, new ImagePaint({asset, fit: 'contain'})),
  new Figure(box, new PatternPaint({asset, width: 16, height: 16}), 120)
]
const sources = [{id: asset, kind: 'external', url: './textures/paper.png'}]
const file = await encodeStudio({nodes, sources})
const doc = decodeStudio(JSON.parse(JSON.stringify(file)))
console.assert(doc.assets.size === 1 && doc.assets.get(asset).state === 'idle')
const model = studioModel(doc.nodes)
model.selection.select(doc.nodes[0])
model.recolor('#123456')
model.history.undo()
const saved = await encodeStudio({...doc, nodes: model.scene.root.children})
console.assert(saved.assets[0].url === sources[0].url)
model.scene.dispose()
doc.assets.dispose()
```

For browser use, pass `doc.assets` to `new CanvasPaint({assets: doc.assets})`. Subscribe with `doc.assets.watch(invalidate)` and explicitly call `await doc.assets.load(id)` for the resources you need. Handle each failure independently. Loading the same ID again retries. Unsubscribe and dispose the store when closing the document.

- **External access** is disabled by default. Supply `decodeStudio(file, {loadExternal})` to opt in. The host callback `loadExternal(source, signal)` controls allowed origins, relative URL resolution, credentials and size limits. Return an owned bitmap or canvas. The store calls `close()` when available on release. The reader treats URLs as opaque data.
- **New browser artwork** can use `await encodeStudio({nodes, assets})` with the [sample store](../examples/bitmap-paints.js). Each referenced ready bitmap or canvas without an original source is captured as one PNG using OffscreenCanvas. A failed capture rejects the save. Keep the previous file until the new one succeeds.
- **Editing** uses the current root children on every save. Keep `sources` from the opened file. Original embedded bytes and external links take precedence over cached pixels. For a permanent pixel edit give the new bitmap a fresh ID and change the paint through history. Keep older IDs available for Undo. A runtime loader alone cannot recover a URL, so supply explicit source records for linked files.

See the [offline tests](../test/studio-assets.test.mjs) and [Chrome pixel comparison](../test/browser/studio.mjs). The browser test checks original pixels at native size and scaled fills with smoothing disabled. Chrome can filter a canvas and a decoded bitmap differently when scaling with smoothing enabled.

## Preserving unknown data

Use `PreservedData` when an editor owns only part of a JSON document. Immediately after opening, encode the understood model **before any edits**. This gives the library a baseline of fields and rows the writer owns. Keep the returned object alongside the document and apply it to each fresh serialization.

```js
import { PreservedData } from 'palka/serialization'

const original = {
  nodes: [
    {id: 'a', x: 10, plugin: {lockedAxis: 'y'}},
    {id: 'b', type: 'custom.mesh', vertices: [1, 2, 3]}
  ]
}
const baseline = {nodes: [{id: 'a', x: 10}]}
const saved = new PreservedData(original, baseline)
const next = saved.apply({nodes: [{id: 'a', x: 24}]})
console.assert(next.nodes[0].x === 24)
console.assert(next.nodes[0].plugin.lockedAxis === 'y')
console.assert(next.nodes[1].type === 'custom.mesh')
```

- The baseline must include all present fields that your editor owns. Normalize legacy formats first. A field absent from the baseline is treated as an extension. A field present in the baseline can be deleted without being recreated on save.
- Each object list uses unique string IDs, scoped by `space` when present. Metadata follows IDs across immutable replacements and reordering. Unrecognized rows retain their original numerical slots where possible. Reusing an opaque ID raises a conflict. Treat numeric tuples and unkeyed arrays as whole values.
- Current fields take precedence. Changing a known object's `type`, `kind` or `version` drops incompatible extras at that level. Extension fields on a removed object return if Undo restores the object before the next open.
- Only JSON values are supported. Preservation covers data, not byte-level formatting. The editor still owns reference policy and validation. Apply size and depth limits before accepting untrusted files. Never execute embedded extension payloads.

### Opening Studio without a plugin

[decodeStudio](../examples/studio/document.js) returns `issues`, `readOnly` and `preserved` alongside the nodes and assets. Pass the entire document to `encodeStudio`. When attached to an editor, update the roots using `encodeStudio({...doc, nodes: model.scene.root.children})`. Passing only the nodes discards preservation state.

```js
import { decodeStudio, encodeStudio } from './examples/studio/document.js'

const file = {
  roots: [{space: 'node', id: 'fx'}],
  records: [{space: 'node', id: 'fx', type: 'plugin.mesh', version: 3,
    data: {vertices: [1, 2, 3]}}]
}
const doc = decodeStudio(file)
console.assert(doc.issues[0].type === 'plugin.mesh')
console.assert(doc.nodes.length === 0)
const copy = await encodeStudio(doc)
console.assert(copy.records[0].data.vertices.length === 3)
doc.assets.dispose()
```

| Input | Studio behavior |
| --- | --- |
| Extra fields on known rows, stops, vertices or assets | Restore the fields on save while keeping current model edits. |
| Unsupported root, nested node, geometry, paint, appearance item or shared style | Keep the entire affected top-level branch outside the editable scene. Report its root ID and reason. Preserve its records, ordering and referenced styles. Other roots remain editable. |
| Unknown asset kind or future asset version | Retain its record and reject loading it. External loaders never receive it. |
| Newer document version than 1 | Set `readOnly`, skip model construction and allow an unchanged copy of the original. Reject attempts to add content. An absent version means version 1. |
| Invalid coordinates, broken references or duplicate IDs in known content | Fail the open. Keep the last working document. |

Inspect `issues` before displaying a partially available drawing. For import validators pass `{strict:true}` to reject unsupported reachable types and versions. Low-level `Serializer.decode` and `decodeFigures` keep strict defaults. Unreferenced records are preserved without executing a decoder. Opaque plugins may use private links that the editor cannot validate.

Run [the compatibility tests](../test/preserved-data.test.mjs) with `node --test test/preserved-data.test.mjs`.

## Studio clipboard

[StudioClipboard](../examples/studio/clipboard.js) uses the figure graph for the selected top-level objects in paint order. The [browser adapter](../examples/studio/editor.js) connects native copy and paste events to the focused canvas through [DomClipboard](clipboard.md#browser-clipboard). The system representation is a `palka.studio/1:` prefix followed by JSON in `text/plain`. It can contain embedded images and external URLs. Ordinary text is ignored.

Try copying the two linked highlights between models after building the package.

```js
import { studioModel } from './examples/studio/model.js'
import { StudioClipboard } from './examples/studio/clipboard.js'
import { decodeStudio, encodeStudio } from './examples/studio/document.js'

const source = studioModel()
const highlights = source.scene.root.children.filter(n => n.shape.style)
source.selection.select(highlights)
const from = new StudioClipboard(source, {})
const doc = decodeStudio({roots: [], records: []})
const target = studioModel(doc.nodes)
const to = new StudioClipboard(target, doc)
to.paste(from.copy())
const [a, b] = target.selection.items
console.assert(a.id !== highlights[0].id)
console.assert(a.shape.style === b.shape.style)
console.assert(a.shape.style !== highlights[0].shape.style)
target.history.undo()
console.assert(target.scene.root.children.length === 0)
target.history.redo()
const saved = await encodeStudio({...doc, nodes: target.scene.root.children})
console.assert(saved.roots.length === 2)
source.scene.dispose()
target.scene.dispose()
doc.assets.dispose()
```

- Copy includes descendants, linked styles and referenced sources. Unrelated assets, document metadata, opaque branches and history stay out of the clipboard. Clipboard transfers use known Studio fields only.
- Pasting the current local copy reuses the linked style. Across documents each paste assigns fresh node and style IDs. Users of one style in that paste share the new instance. Local vertex, appearance item and stop IDs remain scoped to their owners.
- The target reuses an identical embedded source or an exact external URL match. Other assets get fresh IDs, including unresolved sources. Importing an external link never fetches it automatically. For ready browser artwork without source bytes, copying captures a PNG synchronously.
- The target records one insertion command. Undo removes just the imported resources and restores the previous selection. Redo reinstalls the same IDs. Keep the document object passed to the clipboard when saving so its updated sources are included.

See the [model tests](../test/studio-clipboard.test.mjs) and [two-board browser test](../test/browser/studio.mjs).

## Existing file formats

[Board](../examples/board.js) knows its root type from the file reader. The adapter supplies the type on input and writes the payload beside the original version on output. The serialized file still has exactly three top-level fields.

```json
{"version":1,"strokes":[{"id":"a","origin":[0,0],"points":[[0,1],[6,8]]}],"applied":[]}
```

Board uses one codec for the document. Stroke order, IDs, local coordinates and sorted applied operation IDs survive a round trip. The camera, local undo stack and outgoing message queue stay outside the file. The [replica protocol](extensions.md#shared-documents) remains independent of schema migrations. Board still supports only version 1. The Label example demonstrates actual migration.

Run `npm run build`, then `node examples/board.mjs` and `node --test test/serialization.test.mjs test/references.test.mjs test/studio.test.mjs test/studio-gradients.test.mjs test/studio-assets.test.mjs`.
