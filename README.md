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
compiles it with its own TypeScript settings. The existing Palka UI controls
retain their original typed Watcher API.

Use npm ci and npm test to build the UI and standalone events entries and test
the package import without a browser.
