# Connecting Palka to your app

[Palka](../README.md) · [Live examples](https://agasyanc.github.io/palka/) · [Lifecycle examples](first-editor.md#mount-and-unmount)

For the short imports shown here, run `npm install palka@npm:@agasyanc/palka`.
With `npm install @agasyanc/palka`, replace `palka/` in package imports with
`@agasyanc/palka/`. Keep file URLs in browser import maps aligned with your server.
The package exports named subpaths. Use the same version throughout your app so
all views share the same classes. The framework snippets use the [example editor](../examples/layers/),
which you can copy into your project as a starting point. Load its CSS once.
The examples assume a modern browser. No framework package is required by Palka.

## Native browser modules

Serve the built files from one directory. The following page needs only
`dist/geometry.js` at `./palka/geometry.js` relative to the HTML file.

```html
<output id="result"></output>
<script type="importmap">
  { "imports": { "palka/geometry": "./palka/geometry.js" } }
</script>
<script type="module">
  import { Point } from 'palka/geometry'
  document.querySelector('#result').value = new Point(3, 4).distance(new Point())
</script>
```

The page displays 5. For a full editor, copy the [layers import map](../examples/layers/index.html)
and adjust the URLs. Include transitive imports such as `palka/events`.
Serve the files over HTTP. Browsers must receive JavaScript modules with a JavaScript MIME type.

### Browser dependencies

Browser import maps need an entry for each module the browser loads. The table
lists all additional runtime imports, including indirect imports. Prefix each
name with `palka/` and map it to the matching file in `dist/`. Modules omitted
from the table run on their own. Bundlers resolve these imports automatically.

| Module | Also map |
| --- | --- |
| `paint` | `color`, `geometry` |
| `canvas-paint` | `color`, `geometry`, `paint`, `registry` |
| `appearance` | `color`, `events`, `geometry`, `paint` |
| `animation-handles` | `animation`, `motion`, `bezier`, `geometry` |
| `motion` | `bezier`, `geometry` |
| `keyframes` | `animation`, `properties`, `events` |
| `actions`, `assets`, `input`, `history`, `notifications` | `events` |
| `path` | `bezier`, `geometry` |
| `shapes` | `appearance`, `bezier`, `color`, `events`, `geometry`, `paint`, `path` |
| `selection`, `tools` | `events`, `geometry` |
| `dom` | `input`, `events` |
| `dom-clipboard` | `clipboard`, `dom`, `input`, `events` |
| `bezier`, `preview` | `geometry` |
| `gizmo` | `geometry`, `hit` |
| `camera`, `layout` | `events`, `geometry` |
| `viewport` | `camera`, `events`, `geometry` |
| `scene` | `registry`, `events`, `geometry` |
| `rendering` | `registry` |
| `canvas-pipeline`, `webgl-pipeline` | `rendering`, `registry` |
| `ui` | `color`, `number` |

For default control styles, serve `dist/ui.css` as a stylesheet. You can also
use your own CSS. See [styling controls](ui.md#optional-styling).

## Vite

In a Vite app, copy `examples/layers/{card.js,editor.js,editor.css}` into
`src/layers/`. Add `<div id="editor"></div>` to the page and put this in `src/main.js`:

```js
import './layers/editor.css'
import { mountEditor } from './layers/editor.js'

const unmount = mountEditor(document.querySelector('#editor'))
if (import.meta.hot) import.meta.hot.dispose(unmount)
```

Run the app's dev server and drag the violet card. Editing the entry point
should leave one editor in the host after a hot update.

## TypeScript

Palka includes declarations. Use `moduleResolution: "bundler"` with a modern
bundler or `module: "NodeNext"` for Node ESM. A browser project needs the DOM
library for browser-specific types. This example only uses geometry.

```ts
import { Point, type PathSink } from 'palka/geometry'

export function line(sink: PathSink, a: Point, b: Point) {
  sink.moveTo(a.x, a.y)
  sink.lineTo(b.x, b.y)
}
```

Run the project's type checker with `--noEmit`. Type-only imports disappear
at runtime. A sink can be a canvas context or a custom path collector.

## Rails

With importmap-rails, build Palka or extract the release archive and copy its
`dist/*.js` files to `vendor/javascript/palka/`. Keep the version in your
dependency update instructions. Pin the public paths in `config/importmap.rb`:

```ruby
%w[events geometry registry scene].each do |name|
  pin "palka/#{name}", to: "palka/#{name}.js"
end
```

These four pins load `palka/scene`. For the complete editor include the rest
of the [browser example's imports](../examples/layers/index.html). Ensure your
asset pipeline serves the nested files. Check the generated map with
`bin/importmap json` and load a page in the production asset configuration.

For Stimulus, follow the [controller example](first-editor.md#stimulus).
If you vendor the gallery source directly, change its relative imports to pinned
module names when your asset pipeline fingerprints individual files. Dispose the
view before Turbo caches it and reconnect on the next visit. Keep pending document
edits outside the mounted DOM.

## Svelte

Copy the layers files alongside the component and run mounting on the client.
The synchronous callback returns the cleanup function.

```svelte
<script>
  import { onMount } from 'svelte'
  import { mountEditor } from './layers/editor.js'
  import './layers/editor.css'
  let host
  onMount(() => mountEditor(host))
</script>

<div bind:this={host}></div>
```

## Next.js

For the App Router, make the [React wrapper](first-editor.md#react) a client
component by putting `'use client'` at the very top of the file. Import the demo
stylesheet in the app layout. Keep the scene and DOM handles on the client.
Only pass serializable data across the server boundary. The example creates the
DOM inside the effect and returns its cleanup function.

## Node.js

Save this as `distance.mjs` next to your installed dependencies. Run
`node distance.mjs` and expect 5. No browser globals are needed for this path.

```js
import { Point } from 'palka/geometry'
console.log(new Point(3, 4).distance(new Point()))
```

For a stateful example, run [the board script](../examples/board.mjs) from a
built checkout. It opens two replicas and checks undo and retry behavior.
