# Palka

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

Run `npm ci` and `npm test` to build and test both public entry points.
The build emits standalone ES modules and TypeScript declarations in
`dist/types`. For a browser app, serve both JavaScript files and map their
public names before loading the application.

```html
<script type="importmap">
{
  "imports": {
    "palka/events": "/palka/events.js",
    "palka/geometry": "/palka/geometry.js",
    "palka/history": "/palka/history.js"
  }
}
</script>
```

## Geometry

`palka/geometry` exports Point, Line, Rectangle, Circle and Matrix. Circle accepts
independent horizontal and vertical radii. Applications choose how to render
these values or convert them into editable paths.

```js
import { Point, Rectangle } from 'palka/geometry'

const bounds = new Rectangle(0, 0, 120, 80)
const distance = bounds.a_b.distance(new Point(40, 10)) // 10
```

## History

`palka/history` imports `palka/events`. Map both names in browsers.
Use `execute` for a new command and `record` for an edit already applied.
Transactions take detached snapshots of plain data. Pass a custom equality
function to Transaction for other snapshot formats.

```js
import { History, Transaction } from 'palka/history'

const item = {
  x: 0,
  captureSnapshot() { return this.x },
  applySnapshot(x) { this.x = x }
}
const history = new History()
const drag = new Transaction()
drag.begin([item])
item.x = 42
drag.commit(history)
history.undo() // x is 0
history.redo() // x is 42
```

Run `node examples/history.mjs` after building to see a drag, undo and redo
using Point from the geometry module.
