# Changelog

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
