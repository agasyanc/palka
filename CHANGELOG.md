# Changelog

## 1.6.0

- Format NumberInput values while preserving precision for keyboard steps and scrubbing.
- Resize panels with the accessible Splitter in palka/ui. Use pointerDrag in palka/dom for captured drags and dockHeight in palka/layout for floating controls.
- Opt into compact controls and click-through toolbar gaps with .palka-compact and .palka-overlay.
- Camera.reveal pans to world bounds without changing zoom. In Studio, drag the grip below the board or focus it and press arrow keys. Use [ and ] to bring objects into view.

All existing subpaths and import maps remain valid. Numeric scrub gestures cancel on window resize and Escape.

## 1.5.0

### Upgrading from 1.4

The eight new entry points are optional. Use `serialization` for documents,
`shapes`, `appearance`, `paint` and `assets` for artwork, and `canvas-paint`,
`webgl` and `webgl-pipeline` for rendering. Existing import maps can add
just the [dependencies](docs/integrations.md#browser-dependencies) they use.
The full gallery uses the [example import map](index.html). All 49 modules
ship with TypeScript declarations.

### Documents and Studio

- [Save and open Studio drawings](docs/studio.md#save-and-open-a-drawing) as local JSON files. An unsuccessful open keeps the current drawing and its undo history.

- [Copy and paste Studio selections between boards](docs/serialization.md#studio-clipboard) with independent node IDs, shared styles, referenced assets and one-step Undo.

- Add [PreservedData and UnsupportedRecordError](docs/serialization.md#preserving-unknown-data). Studio retains unknown fields and unavailable plugin records. Future document versions open read-only for copying.

- Serialize [Studio images, patterns and shared assets](docs/serialization.md#studio-images-and-patterns). Reopen embedded PNGs offline and retain external or missing sources across saves.

- Preserve [Studio gradients](docs/serialization.md#studio-gradients) in fills and strokes, including stop IDs, author order, affine transforms and shared styles.

- Add [Codec and Serializer](docs/serialization.md) for registered types and stepwise migrations. The [Studio adapter](docs/serialization.md#nested-studio-groups) restores nested groups, local transforms, drawing order, [editable Bézier paths](docs/serialization.md#editable-studio-paths) and shared styles across reordered records. Board keeps its version 1 JSON and operation protocol.

- Add [nested groups and rotation](docs/studio.md#groups-and-rotation) in Studio. Ungroup preserves world transforms including reflection and shear. Each operation supports Undo and Redo.

### Rendering and artwork

- Add [WebGLPipeline and WebGLRenderContext](docs/webgl-pipeline.md) and a side-by-side Canvas and WebGL example with a shared scene and camera.

- Add [WebGLDevice, WebGLSurface and WebGLRenderTarget](docs/webgl.md). Shader now follows display density, resizes with the page and rebuilds GPU resources after context loss.

- Add [ShaderPaint](docs/shader.md), a WebGL 2 example and a benchmark comparing direct shading with shared animated tiles.

- Add [ImagePaint, PatternPaint and imageFit](docs/paint.md#images-and-patterns). CanvasPaint can resolve bitmap assets in both Studio and the interactive Paint example.

- Add [Assets](docs/assets.md) and a gallery example for deferred images, editable pixels and procedural frames. A store shares pending loads, rejects cancelled requests and releases owned data.

- Add the interactive [Paint editor](docs/paint.md#interactive-editor) with three gradient types, stop editing, reversible gestures and animation preview.

- Add [paintTransform and the CanvasPaint registry](docs/paint.md#canvas-paint-registry). Studio shares native gradients across repeated draws and accepts custom paint adapters.

- Add [solid and gradient paints](docs/paint.md) in `palka/paint`. Fill and Stroke accept colors as before and expose a Paint. Read a solid color through `paint.color` after narrowing to `SolidPaint`.

- Pair geometry with local or linked paint using `Shape` and `Style`. [Studio](docs/studio.md#linked-styles) now supports layered fills and strokes, shared edits, detaching and undoing links. Studio color strings use Palka hex or RGB syntax.

- Add [immutable fills, strokes and ordered appearance stacks](docs/appearance.md) in `palka/appearance`.
- Add [parametric geometry](docs/path.md#parametric-shapes) in `palka/shapes` and [cached path bounds](docs/path.md#local-bounds) in `palka/path`.
- [Convert shapes to editable paths](docs/studio.md#convert-a-shape-to-a-path) in Studio with a single undo step. Custom Studio tools now pass geometry to `new Figure(geometry, color, x, y)`.

## 1.4.0

### Upgrading from 1.3

For a hand-written [browser import map](docs/view.md#import-map), add
`palka/hit` when using `palka/gizmo` and `palka/geometry` when using
`palka/selection` or `palka/tools`. Serve all files from the same version.
The scoped npm package resolves these imports internally.

### Editing and hit testing

- Build contours with [PathVertex and path edits](docs/path.md). Try drawing, splitting and moving points in [Paths](docs/path.md#interactive-editor).
- Use [HandTool](docs/view.md#hand-tool), [ShapeTool](docs/editing.md#shape-tool) and [PenTool](docs/path.md#pentool) with your own storage. Compare parametric shapes and editable contours in Shapes.
- Reuse TranslateInteraction, MarqueeInteraction and SelectionPress independently of MoveTool.
- Compose ordered hit tests with HitGroup and return typed [scene hits](docs/scene.md) including segment parameters.

- Edit path vertices and handles in [Studio](docs/studio.md#try-a-complete-edit). Hover, resize, snap and duplicate selections. Click-created shapes appear on release.

- Add [MoveTool](docs/editing.md#move-tool) for selection and drag gestures. Try it in Paths and the new [Studio editor](docs/studio.md).

- Add [SpatialIndex.findLast](docs/data.md#spatial-queries) for reverse-order spatial searches with early exit and typed results.

- Resolve [Registry](docs/scene.md#registry) services with one table lookup per prototype. Defaults and overrides keep their existing precedence and release behavior.

### Properties and animation

- Explore [auto-orientation and a synchronized speed graph](docs/animation.md#auto-orientation-and-speed-graph) in the Motion gallery example.

- Add [optional interpolator derivatives](docs/animation.md#optional-interpolator-derivatives). [Velocity](docs/animation.md#sample-velocity) now defaults to `auto`. Choose `numeric` for the previous estimate or `analytic` to disable numerical fallback.

- [Estimate 2D velocity](docs/animation.md#sample-velocity) with `velocityAt` for position tracks and custom samplers, including one-sided limits at Hold jumps and corners.

- Compute [cubic tangents](docs/data.md#cubic-tangents) and [motion derivatives](docs/animation.md#direction-and-velocity) with `cubicTangent`, `Curve.derivative`, `CubicMotion.tangent` and `CubicMotion.derivative`.

- [Drag spatial and temporal handles](docs/animation.md#drag-spatial-and-temporal-handles) with the optional `animation-handles` entry. Preview linked intervals and undo both in one step.

- [Edit split motion paths](docs/animation.md#edit-one-side-of-a-split) with `CubicMotion.split`, optional `Interpolator.split`, immutable `Track.withInterpolator` and undoable `KeyframeEditor.setInterpolator`.

- [Edit Bézier handles](docs/data.md#editing-handles) with free, aligned or mirrored movement and compute [automatic tangents](docs/data.md#automatic-handles) for open and closed paths.

- Sample [spatial motion](docs/animation.md#spatial-motion) by distance or Bézier parameter with optional `palka/motion`. Reuse [arc length tables](docs/data.md#arc-length-tables) from `palka/bezier`.

- [Insert keys without changing motion](docs/animation.md#insert-a-key-without-changing-motion) with `Track.insertKey` and undoable `KeyframeEditor.insertKey`. Persist optional `key.domain` for restricted intervals.

- [Shape interval timing with Curve](docs/animation.md#curves-and-easing) using easing presets, cubic Bézier controls or a custom function. Hold bypasses easing and numeric overshoot reaches expressions.

- [Constrain property and channel outputs](docs/animation.md#normalization-order) after formulas. Use [numberConstraint](docs/properties.md#output-constraints-and-rounding) for bounds, steps and rounding.

- [Choose interpolation by value type](docs/animation.md#choosing-an-interpolator) with optional `ValueType.mix`. Shared `number`, `boolean` and `string` types provide linear or Hold defaults. Existing types without a mixer keep Hold.

- [Preview key edits with expressions](docs/animation.md#preview-with-expressions) using `KeyframeEditor.frame()`. History retains the original key values.

- Apply [expressions](docs/animation.md#expressions-and-base-values) to properties and channels. Read their original inputs with `EvaluationContext.base()`.

- Combine tracks with [custom sources and typed frame inputs](docs/animation.md#custom-sources-and-frame-inputs) in EvaluationContext.

- Use [KeyframeEditor.edit](docs/animation.md#one-gesture-for-several-tracks) to preview and commit multiple typed tracks as one undoable gesture.

- [Compose animated channels](docs/animation.md#composing-channels) with whole properties in EvaluationContext and KeyframeEditor.

- [Edit keyframes](docs/animation.md#editing-keyframes) across a selection with isolated previews and one undo command per gesture.

- Describe values and bind edits to selections with [Properties](docs/properties.md).
- Evaluate typed [animation tracks](docs/animation.md) at independent times without writing to the document.

## 1.3.0

- Register [editor actions](docs/keyboard.md#shared-editor-actions) once and share their enabled and checked state across menus, shortcuts and controls. Browser import maps need both `palka/actions` and `palka/events`.
- Mount and remove extensions with [EditorSession](docs/session.md). Map `palka/session` on its own.
- Schedule edge scrolling during a drag with [AutoPanController](docs/view.md) and find matching scene ancestors with `findAncestor`.
- Record synchronous edits with [Transaction.run](docs/editing.md#one-synchronous-edit) and group changes with `MacroCommand.combine`. Reentrant transaction calls can no longer replace the snapshots needed for rollback.
- Release active and previous tools even when a deactivation hook throws during disposal.

## 1.2.0

- Compose Canvas, HTML and SVG with [render layers](docs/scene.md). Use an ordered spatial index for repeated geometry queries.
- Add [native UI controls](docs/ui.md), optional CSS, cancellable edits, numeric expressions and channel-aware color changes.
- Build toolbars, menus, tooltips, panels, dialogs and tabs with keyboard and focus handling.
- Manage [workspace layout](docs/layout.md), panel registration, stacking, resizing and versioned snapshots.
- Schedule [inspector sections](docs/inspector.md) and present [notifications](docs/notifications.md) with optional toast controls.
- Route [shortcuts](docs/keyboard.md), [text input and composition](docs/text-input.md) and [clipboard events](docs/clipboard.md) per editor. Register lazy multi-format codecs independently of the DOM.
- Add [scrollbars](docs/view.md#scrollbars) and [cursor themes](docs/view.md#cursors) with optional DOM integration.

**Import maps.** Add `palka/events` if you load `palka/input` or `palka/dom`.
See [browser dependencies](docs/integrations.md#browser-dependencies) for the new modules.

## 1.1.0

- Add renderer-independent edge scrolling with `AutoPan` in `palka/camera`.

## 1.0.1

- Adopt the MIT license for this version. The 1.0.0 release retains its ISC license.
- Publish [live examples](https://agasyanc.github.io/palka/) for layered rendering, undo and local board replicas.
- Add integration guides, describe Palka's origins in Typlr and check documentation links in CI.
- Keep the 23 library entry points and their runtime behavior unchanged.

## 1.0.0

- Release geometry, events, scenes, rendering, input, tools, selection and history as independent ES modules with TypeScript declarations.
- Include a layered browser editor and runnable history and board examples.
