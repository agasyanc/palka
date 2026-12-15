# Changelog

## Unreleased

- Add [DomClipboard](docs/clipboard.md#browser-clipboard) for editor-scoped events and system clipboard transfers.

- Add [Clipboard, ClipboardCodec and ClipboardData](docs/clipboard.md) in the standalone `palka/clipboard` module.

- Add [Cursor, CursorTheme and DomCursor](docs/view.md#cursors). Import maps using `palka/input` now need `palka/events`.

- Add [Scrollbars and scrollbarGeometry](docs/view.md#scrollbars) to `palka/camera` for renderer-independent navigation.

- Add Toast and ToastRegion to `palka/ui` with keyboard actions and pausable timers.

- Add [Notifications](docs/notifications.md) with stable IDs, immutable snapshots
  and change subscriptions. Import maps need `palka/notifications` and `palka/events`.

- Add resolvePlacement and PanelLayout with responsive bounds, stacking and
  versioned snapshots. Browser import maps for palka/layout now also need
  palka/events and palka/geometry.

- Add moveRect and resizeRect for bounded movement and eight resize handles in palka/geometry.

- Add the DOM-free palka/layout entry with PanelRegistry and availableArea.

- Add Menu, MenuButton and ContextMenu with nested commands and keyboard navigation.

- Add Popover and placePopover to palka/ui for element and coordinate anchors.

- Add native Select with grouped options, stable focus and silent model updates.

- Add native Slider and ColorInput with cancellable previews. Browser import maps
  using `palka/ui` now need both `palka/color` and `palka/number`.
- Add ColorChange, parseColorChange and applyColorChange for independent RGB and opacity edits.

- Add Field, Input and NumberInput with keyboard input, pointer scrubbing and cancellable drafts.

- Add DOM-free number expressions and edit sessions in `palka/number`.
- Compose render layers and query stable geometry with a spatial index.
- Add native Button, Toggle and Checkbox in `palka/ui`, with optional `palka/ui.css`.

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
