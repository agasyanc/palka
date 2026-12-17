# Studio · an infinite drawing board

[Open Studio](https://agasyanc.github.io/palka/#studio) · [Model](../examples/studio/model.js) · [Browser adapter](../examples/studio/editor.js)

The camera illustration consists of 23 independent objects. Try moving the
white reflections together, recoloring the body, or drawing beyond the screen.
Use **Fit** to return to the whole drawing. Choose **Save** before resetting,
leaving Studio or reloading. The gallery keeps no automatic backup.

## Save and open a drawing

1. Select a camera part, apply **Image** and choose **Convert to path**.
   Return to Move, Shift-click another part, group the selection and rotate it.
2. Finish the current gesture or pen path. Choose **Save** or press Ctrl/⌘ + S
   with the board focused. Check the browser download named `studio.palka.json`.
   Every save requests a new download. The browser controls its final name and location.
3. Open Studio in a fresh tab. Choose **Open** or press Ctrl/⌘ + O and select
   the downloaded JSON. Confirm replacement if the current board has edits.
   A cancelled or failed open keeps the current board and its history.
4. The new view fits the drawing. It starts with an empty selection and history.
   Move a group, undo the move and save again. The camera, active tool, selection,
   undo stack and unfinished gestures stay outside the file.

The [file controls](../examples/studio/files.js) decode embedded images locally.
External URLs stay offline and are retained when saving. Studio reports unavailable
resources and unsupported entries. Unsupported top-level branches remain in the
file outside the editable scene. Opening a newer document format leaves the current
drawing intact. Keep the original file for a compatible editor.

The [serialization example](serialization.md#studio-round-trip) reopens the camera drawing
from JSON with the two highlights linked. The same adapter powers Save and Open
and supports [nested groups](serialization.md#nested-studio-groups) of rectangles,
ellipses, lines and [editable paths](serialization.md#editable-studio-paths)
with solid colors, [gradients](serialization.md#studio-gradients),
[images and patterns](serialization.md#studio-images-and-patterns).
The document adapter keeps embedded images and external links available for
saving even when the runtime cannot display them.
It preserves stop IDs, paint matrices, vertex IDs, Bézier handles, closure, local transforms,
paint order and shared styles across groups.

When a plugin is unavailable, the [document adapter](serialization.md#opening-studio-without-a-plugin)
reports the affected roots and carries their data through saves. Inspect
`issues` and `readOnly` before mounting the editable scene. Pass the returned
`preserved` state along with the latest roots on every save.

## Run locally

Follow [Run locally](../README.md#run-locally) and open
[Studio on localhost](http://127.0.0.1:8080/#studio). The example uses
the gallery import map. It requires no application server or editor framework.

## Controls

Focus the board before using shortcuts.

| Action | Pointer | Keyboard |
| --- | --- | --- |
| Document | Open a local JSON file or Save a copy. | Ctrl/⌘ + O and Ctrl/⌘ + S |
| Select | Move tool, click or drag a box. Shift toggles an object or extends a box selection. | V, then [ or ] to step through the stack. Shift adds. Ctrl/⌘ + A selects all. |
| Move | Drag a selected figure to move the selection. Shift constrains to 45° increments. | Arrows move by one unit, Shift by ten. |
| Group | In Move, select at least two objects and choose **Group**. **Ungroup** opens one level. | Ctrl/⌘ + G and Ctrl/⌘ + Shift + G |
| Rotate | Drag the round grip beyond the top right corner. Shift snaps the turn to 15° steps. | Tab to **Rotate 90°** and press Enter. |
| Resize | Drag any of the eight grips on the Move frame. Shift keeps proportions. Alt fixes the center. | Hold Ctrl/⌘ to bypass snapping. |
| Copy | Alt-drag a body, or use Duplicate. | Ctrl/⌘ + C and V work between Studio boards. Ctrl/⌘ + D duplicates locally. |
| Convert | Select one or more shapes and choose **Convert to path**. | Tab to the button and press Enter. |
| Nodes | Double-click an editable path in Move or select it with Nodes. Drag squares or round controls. | N enters Nodes. [ and ] cycle controls. Arrow keys nudge. |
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
   Open Studio in a second tab, focus its canvas and paste. The system
   clipboard carries the selected roots and their dependencies between boards.
   Use Command on macOS. The extra Control shortcuts on macOS stay local.
   Undo once to remove the paste and restore the previous selection.
   See [selection serialization](serialization.md#studio-clipboard).

## Linked styles

1. In Move select the two white reflections in the camera lens one at a time.
   Both already use the same style. The status shows **Linked**.
2. With one reflection selected, turn on **Edit shared** and choose a swatch.
   Both reflections change. Undo and Redo affect them together.
3. Choose **Layered** to paint a base fill, translucent wash, wide ink outline
   and narrow colored stroke in that order. Open paths get the two strokes.
   Swatches recolor the base and narrow stroke. The wash and outline stay fixed.
4. Turn off **Edit shared** and choose a different swatch. Only the selected
   figure changes. Undo restores its link. **Detach** keeps the current
   appearance and removes the link explicitly.
5. Select two closed figures or two open ones with Shift. **Link style**
   applies the first selected figure's style to the group. If it has a local
   appearance, Studio creates one shared resource. Mixing open and closed
   figures disables linking to avoid losing the paint on a line.

Changing tools or selecting a different style resets shared editing. Duplicates
and local pastes retain links, while editable vertices are independent.
A paste into another document creates a separate style shared by the pasted users.
The preset uses the item IDs `body`, `wash`, `outline` and `edge`. Custom tools
can pass an [Appearance or Style](appearance.md#shapes-and-shared-styles) to
`new Figure(geometry, source, x, y)` or use a hex or RGB string. The canvas
uses visible fills and strokes for both painting and picking, including dash
patterns. The visual bounds use half the widest visible stroke as padding,
which is exact for the preset's round joins and approximate for sharp miters.

In Move, select a figure and click **Image** or **Pattern**. Both presets
replace the body and edge paint while preserving a layered wash and outline.
With **Edit shared** active, all consumers use the same resource ID. The
landscape fits each geometry separately. The mosaic repeats every 80 local
units. A local change detaches the appearance. Undo restores the link.
Selection, hover and snapping use geometry, including transparent areas of
a bitmap. For controls that transform the paint independently of the object,
try the [Paint editor](paint.md#interactive-editor).

Studio extensions can pass a [gradient](paint.md) to either a fill or a stroke.
The example renders all three built-in gradients on Canvas. Swatches replace
the paint on the preset's body and edge with a solid. There is no gradient
editing UI. Picking uses the painted geometry and ignores wholly transparent
gradients. It does not sample the alpha at the pointer.

## Convert a shape to a path

Draw an ellipse and choose **Convert to path**. Studio enters Nodes for a
single figure. Drag one of the four mirrored handles or press ] to select
a control and use the arrow keys. Undo the edit, then undo the conversion
to restore the exact ellipse. Redo restores the same vertices and handles.
The editable ellipse is a [cubic approximation](path.md#parametric-shapes).

A mixed selection converts all parametric shapes in one undo step. Existing
paths stay untouched. The objects retain their IDs, order, transforms and
appearance. Lines stay open. Filled shapes keep their fill without gaining
a stroke. In Nodes, Delete still removes whole objects.

## Groups and rotation

1. In Move, Shift-click two camera parts and choose **Group**. Click empty space and select either part again. The outer group stays together when you move, scale, rotate, duplicate or delete it.
2. Shift-click a third part and group again. **Ungroup** releases only the immediate children of each selected group. Repeat to reach individual paths for Nodes editing. The status counts top-level objects.
3. Drag the round grip to turn the selection around the center of its initial world bounds. Hold Shift to snap the change in angle. Escape restores the original transforms and selection. Releasing after a change creates one Undo step. **Rotate 90°** turns clockwise.
4. Rotate a group, stretch one side, then ungroup. The artwork keeps its world-space shape. Undo restores the original hierarchy and selection. Redo releases the same children again.

Click picking tests painted descendants from front to back and returns their outer group. Empty space between members lets the click reach objects behind them. Marquee selection intersects the group's world bounds. A group of nonadjacent objects takes the frontmost selected slot and keeps its members in paint order. Intervening unselected objects can end up behind the group. Undo restores the exact former slots.

Appearance controls apply to the selected groups' leaf figures. Copies have new node IDs and independent editable paths, and retain shared style links. Groups survive deselection and tool changes within the current board. Reloading still resets the example.

### Transform representation

Studio stores position, rotation, signed scale and one shear component. Its local linear transform is a rotation times an upper triangular matrix with rows `[scale.x, shear]` and `[0, scale.y]`. On ungroup, Studio multiplies the parent and child local matrices and factors the result back into these fields. This preserves a rotated child inside a nonuniformly scaled parent. The same calculation handles world-axis resizing. Geometry and paint coordinates stay local.

## Reuse the pieces

The [model](../examples/studio/model.js) has no DOM or Canvas dependency.
A figure stores local geometry, a transform and appearance. It can share
immutable shapes between copies. Each editable path is cloned independently.
A line keeps signed extents so drawing left or up preserves its slope.
The hit tester works in local coordinates and converts screen tolerance by
zoom. The marquee selects by intersecting object bounds. A temporary selection
becomes a Group node only through the explicit Group command.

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
traverse the same hierarchy. Group nodes contribute transforms and have no drawing code.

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
stroke width determine visual bounds. Selection uses geometry bounds.

[Selection transforms](../examples/studio/transform.js) use TransformGizmo,
scaleFromDrag and one SnapResolver per gesture. The scene and overlay share
a camera. Hover, guides and handle positions stay outside document history.

Pass factories to `mountStudio` to add tools at startup. For example, this
stamp adds a circle on release. The editor supplies its button and shortcut.

```js
import { mountStudio } from './examples/studio/editor.js'
import { Figure } from './examples/studio/model.js'
import { EllipseGeometry } from 'palka/shapes'

function stamp({add, color}) {
  return {
    name: 'stamp', label: 'Stamp', shortcut: 's', cursor: 'crosshair',
    pointerup({worldX, worldY}) {
      add(new Figure(new EllipseGeometry(24, 24), color(), worldX - 12, worldY - 12))
    }
  }
}

const dispose = mountStudio(document.querySelector('#editor'), {extensions:[stamp]})
```

- Return a fresh tool per editor with a unique name. Optional shortcuts are
  single letters. Studio rejects collisions. A tool can expose a short `hint`.
- The factory receives `scene`, `selection`, `view`, `pipeline`, `paints`, `assets`, `history`,
  `add(figure)`, `remove()`, `group()`, `ungroup()`, `rotate(radians)`, `change(fn)`, `color()` and `refresh()`.
  Selection can contain Figure and Group nodes. Use `figures(selection.items)` from the Studio model for leaf-only operations.
  Register decoded images or canvases in `assets`. Changes invalidate the
  scene. Pass an ImagePaint or PatternPaint to `new Figure(geometry, paint)`
  or set it on individual fills and strokes. Studio disposes its own store.
  Register custom [Canvas paint adapters](paint.md#canvas-paint-registry)
  on `paints` and call the returned release function in the extension's
  `dispose()`. Studio uses this instance for both the scene and tool preview.
  For a new object type, extend Figure, define local bounds and register a
  renderer and hit tester when needed. Override `clone()` to preserve custom geometry and allocate an independent node. Use history for document changes.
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
