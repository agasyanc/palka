# Scene and rendering

[Palka](../README.md) · [Data and geometry](data.md) · [Editing](editing.md) · [View and input](view.md)

- [Scene nodes and registries](#scene-nodes-and-registries)
- [Render views](#render-views)
- [Render pipeline](#render-pipeline)
- [Caching geometry](#caching-geometry)
- [Canvas 2D surface](#canvas-2d-surface)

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

### Find a container

`findAncestor` tests the starting node first and stops at the nearest match.
Start at `node.parent` to exclude the node itself. A missing start or a search
with no match returns `null`. Only an acyclic parent chain ending in `null` is
required. Each editor decides what to accept and how to handle a miss.

```js
import { findAncestor } from 'palka/scene'

function dropTarget(hit, items) {
  return findAncestor(hit, node => node.canAcceptChildren(items))
}
```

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
The nearest prototype with a registration wins. A default for a subclass
takes precedence over an explicit registration for its parent. A miss returns
`undefined`. Each registry keeps one table keyed by prototype. Lookup reads
the active service once per visited prototype without caching individual nodes.

- `registerDefault(type, service)` sets or replaces the built-in service.
  An active override stays in effect until removed.
- `register(type, service)` replaces the override and returns a release function.
  A stale release cannot remove a newer registration, even for the same service.
- `unregister(type)` returns `true` only when it removes an override. Like release,
  it restores the latest default or resumes lookup on the parent prototype.
- `clear()` removes both defaults and overrides from this registry.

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
parameters. The signature is `Scene<Node, Root, Query, Hit = Node>`.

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

### Typed hits

The fourth type parameter selects the result of the scene's hit testers.
Omit it for node-only picking. Use a union to mix existing testers with
detailed hits, for example when a curve tester already computed a parameter
that the pen needs to split the curve.

```ts
import { Scene, SceneNode } from 'palka/scene'

type Query = { x: number, y: number }
type Hit = SceneNode | { kind: 'curve', node: SceneNode, t: number }
const scene = new Scene<SceneNode, SceneNode, Query, Hit>(new SceneNode('root'))

function pick(query: Query) {
  return scene.findChild(scene.root, node =>
    scene.hitTesters.resolve(node)?.test(query, node) ?? null)
}
```

Register testers as usual. A tester can return the node directly on simple
hits and return details only when needed. A miss is always `null`.
`findChild` infers its own result type from the callback. A timeline may
return a frame number, including zero, even if its registry returns nodes.
Keep the result local to the current query. Geometry and transforms may
change between a hover and a press.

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
