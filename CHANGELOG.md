# Changelog

## Unreleased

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
