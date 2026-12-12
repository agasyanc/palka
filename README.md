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

Typlr vendors src/core/watcher.ts under its historical core/watcher import and
compiles it with its own TypeScript settings.

Run `npm ci` and `npm test` to compile the module and run its tests.

## Geometry

`palka/geometry` exports Point, Line, Rectangle, Circle and Matrix. Circle accepts
independent horizontal and vertical radii. Applications choose how to render
these values or convert them into editable paths.

```js
import { Point, Rectangle } from 'palka/geometry'

const bounds = new Rectangle(0, 0, 120, 80)
const distance = bounds.a_b.distance(new Point(40, 10)) // 10
```
