# Studio · an infinite drawing board

[Open Studio](https://agasyanc.github.io/palka/#studio) · [Model](../examples/studio/model.js) · [Browser adapter](../examples/studio/editor.js)

The camera illustration consists of 23 independent objects. Try moving the
white reflections together, recoloring the body, or drawing beyond the screen.
Use **Fit** to return to the whole drawing. Changes live in memory. Reset,
navigation to another example and reload discard the drawing.

## Run locally

Follow [Run locally](../README.md#run-locally) and open
[Studio on localhost](http://127.0.0.1:8080/#studio). The example uses
the gallery import map. It requires no application server or editor framework.

## Controls

Focus the board before using shortcuts.

| Action | Pointer | Keyboard |
| --- | --- | --- |
| Select | Move tool, click or drag a box. Shift toggles an object or extends a box selection. | V, then [ or ] to step through the stack. Shift adds. Ctrl/⌘ + A selects all. |
| Move | Drag a selected figure to move the selection. Shift constrains to 45° increments. | Arrows move by one unit, Shift by ten. |
| Resize | Drag any of the eight grips on the Move frame. Shift keeps proportions. Alt fixes the center. | Hold Ctrl/⌘ to bypass snapping. |
| Copy | Alt-drag a body, or use Duplicate. | Ctrl/⌘ + C, V and D copy, paste and duplicate within this board. |
| Nodes | Double-click a Pen path in Move or select it with Nodes. Drag squares or round controls. | N enters Nodes. [ and ] cycle controls. Arrow keys nudge. |
| Draw | Drag out a rectangle, ellipse or line. Shift constrains proportions or angle. Alt draws from the center. | R, E or L then Enter creates a default shape in the center. |
| Pen | Click for corners, drag for tangents. Shift constrains, Alt separates handles. Click the gold start point to close. | P, arrows to position the cursor, A to place each point. Enter finishes an open path. Backspace removes the last point. |
| Color | Choose a swatch. In Move it also recolors the selection. | Tab to a swatch and press Enter. |
| Pan | Hand or hold Space and drag. | H then arrows, V returns to Move. |
| Zoom | Wheel at the pointer or use the zoom buttons. | + and − zoom at the center. 0 fits the scene. |
| History | Undo, Redo and Delete buttons | Ctrl/⌘ + Z, Ctrl/⌘ + Shift + Z, Delete or Backspace. |

Escape cancels an active edit. Lost pointer capture also cancels it. Camera
navigation is independent of document history. Without an edit, Escape clears
the selection and returns to Move.

## Try a complete edit

1. Choose Rectangle and hold the pointer still. A click creates a default shape
   only on release. Drag beyond four screen pixels to see a draft instead.
   Ellipse and Line use the same threshold. Escape discards the draft.
2. Switch to Move. Hover highlights the topmost hit on the overlay. Move
   a selection near another object and look for pink guides. The left, center
   and right coordinates and their vertical equivalents snap within five
   logical pixels. A resize snaps the active edge or corner. Shift constraints
   take priority. Ctrl/⌘ temporarily disables snapping.
3. Shift-click several objects and drag a grip. The opposite grip remains
   fixed unless Alt is held. Alt on the body starts a copy after the drag
   threshold. Escape rolls the whole gesture back. A completed copy is one
   history entry, even for multiple figures.
4. Choose Pen, drag to create curved points and press Enter. Press N.
   Shift-click square anchors to toggle membership. Drag a box to select
   anchors, Shift to add, Alt to subtract. Dragging a square moves the
   selected anchors. Shift constrains the direction to 45° increments.
   Alt holds the handles in place. Drag a round handle with Alt to break
   its link, or Shift to constrain its local angle. Try Escape mid-drag,
   then complete the gesture and compare Undo and Redo.
5. Press V to return to whole objects. Copy and paste a contour and edit
   its vertices independently. Copies preserve stack order, shape and scale.
   Duplicate and successive pastes offset by 16 world units per axis.
   The clipboard belongs to this editor instance and clears on reset.

Nodes operates on Pen paths. Rectangles, ellipses and lines keep their
parameters. In Nodes, Delete still removes whole objects.

## Reuse the pieces

The [model](../examples/studio/model.js) has no DOM or Canvas dependency.
A figure stores a local shape, a world position in a flat scene and a color.
A line keeps signed extents so drawing left or up preserves its slope.
The hit tester works in local coordinates and converts screen tolerance by
zoom. The marquee selects by intersecting object bounds. A multi-selection
lasts until selection changes and creates no permanent group.

The [MoveTool](editing.md#move-tool) factory reads the selection after press.
Each translation applies total displacement to transaction snapshots. A return
to the origin creates no history entry. Deletion records stack indices so
undo can reinsert nonadjacent figures in order.

The [browser adapter](../examples/studio/editor.js) registers a Canvas renderer
and composes two surfaces with RenderLayers. The lower surface draws the scene.
The upper one shows selection and shape previews. Both receive one view per
frame, with logical coordinates independent of display density. The grid uses
camera pan modulo a zoom-dependent spacing, so its cost is independent of the
distance traveled. The drawing is unbounded, but rendering and picking still
visit objects in a flat scene.

To embed the example in this repository, load the gallery stylesheet and
import map, then mount it inside an empty element.

```js
import { mountStudio } from './examples/studio/editor.js'

const dispose = mountStudio(document.querySelector('#editor'))
// Call dispose() before removing the editor.
```

The example owns its figure types, color palette and shortcuts. They are
outside the npm API. See [model tests](https://github.com/agasyanc/palka/blob/main/test/studio.test.mjs) and
[Chrome tests](https://github.com/agasyanc/palka/blob/main/test/browser/studio.mjs) for executable examples.

## Pen and custom tools

[Pen](../examples/studio/pen.js) is a Studio extension. It uses the public
`PenTool` and `Path` classes. While drawing, Escape cancels the current press
or discards the unfinished contour between presses. Holding Space temporarily
switches to Hand. Finish with Enter or close the contour before choosing another
tool. A completed path is one undo step. Move and recolor it as a whole.
[Nodes](../examples/studio/nodes.js) and the [Paths example](path.md#interactive-editor)
share [vertexEdit](../examples/vertex-edit.js). It snapshots affected vertices
once per gesture, applies local offsets and records the final patch. Studio
converts through the inverse world transform after scaling. Control points
outside the painted curve do not enlarge its frame. Cubic extrema and the
stroke width determine path bounds.

[Selection transforms](../examples/studio/transform.js) use TransformGizmo,
scaleFromDrag and one SnapResolver per gesture. The scene and overlay share
a camera. Hover, guides and handle positions stay outside document history.

Pass factories to `mountStudio` to add tools at startup. For example, this
stamp adds a circle on release. The editor supplies its button and shortcut.

```js
import { mountStudio } from './examples/studio/editor.js'
import { Figure } from './examples/studio/model.js'

function stamp({add, color}) {
  return {
    name: 'stamp', label: 'Stamp', shortcut: 's', cursor: 'crosshair',
    pointerup({worldX, worldY}) {
      add(new Figure('ellipse', color(), worldX - 12, worldY - 12, 24, 24))
    }
  }
}

const dispose = mountStudio(document.querySelector('#editor'), {extensions:[stamp]})
```

- Return a fresh tool per editor with a unique name. Optional shortcuts are
  single letters. Studio rejects collisions. A tool can expose a short `hint`.
- The factory receives `scene`, `selection`, `view`, `pipeline`, `history`,
  `add(figure)`, `remove()`, `change(fn)`, `color()` and `refresh()`.
  For a new object type, extend Figure, define local bounds and register a
  renderer and hit tester as Pen does. Override `clone()` to preserve custom geometry and allocate an independent node. Use history for document changes.
- Optional `pointerdown`, `pointerdrag`, `pointerup` and `pointermove` receive
  normalized input including a world-space `pointer` and logical screen
  coordinates. Return true from `keydown(event)` to consume an idle shortcut.
  `renderOverlay(ctx, {matrix, zoom})` draws a preview in world coordinates.
- Implement `cancel()` to restore a preview and return true when handled.
  The tool registry invokes `activate(context)` and `deactivate(context)`
  on mode changes. The temporary Hand switch sets `context.temporary`.
  Release external listeners in `dispose()`.

These hooks are local to the Studio example. The underlying [Tools registry](editing.md#tools)
can also be used independently in editors with different input and rendering systems.
