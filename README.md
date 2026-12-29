<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/palka-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/palka-light.png">
    <img alt="Palka" src="docs/assets/palka-light.png" width="420">
  </picture>
</h1>

Build a 2D editor from independent ES modules. Use a single geometry function, add undo
to an existing model, or share a scene between several views. Palka ships TypeScript
declarations and has no runtime package dependencies.

[**Try Palka in your browser →**](https://agasyanc.github.io/palka/) · [First editor](docs/first-editor.md) · [Examples](#examples) · [Module guide](#module-guide) · [Extensions](docs/extensions.md) · [UI controls](docs/ui.md)

[![CI](https://github.com/agasyanc/palka/actions/workflows/ci.yml/badge.svg)](https://github.com/agasyanc/palka/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/agasyanc/palka)](https://github.com/agasyanc/palka/releases)
[![License](https://img.shields.io/badge/license-MIT-6751da)](LICENSE)

## Install

Install [@agasyanc/palka](https://www.npmjs.com/package/@agasyanc/palka) and import a public subpath:

```sh
npm install @agasyanc/palka
```

```js
import { Point } from '@agasyanc/palka/geometry'

console.log(new Point(3, 4).distance(new Point())) // 5
```

The repository examples and guides use the short name `palka/…`. To use them
unchanged in an npm app, install with an alias instead:

```sh
npm install palka@npm:@agasyanc/palka
```

For offline use, download `palka-1.6.0.tgz` from [GitHub releases](https://github.com/agasyanc/palka/releases).
The archive uses the short name too.
Both distributions include 49 ES modules and an optional stylesheet.

See the [1.6 release notes](CHANGELOG.md#160) and [resizable controls](docs/ui.md#resizable-controls).

Upgrading from 1.4? See the [1.5 release notes](CHANGELOG.md#150) for the new optional modules.

Upgrading a hand-written import map from 1.3? Check the [new dependencies](CHANGELOG.md#140).

Upgrading an import map from 1.1? Add `palka/events` when using `palka/input`
or `palka/dom`. See the [module dependencies](docs/integrations.md#browser-dependencies).

## Run locally

Use Node.js 22, npm and Python 3 for this walkthrough. From a fresh checkout:

```sh
git clone https://github.com/agasyanc/palka.git
cd palka
npm ci
npm run build
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [the gallery](http://127.0.0.1:8080/). Drag the violet card,
open its HTML note, then press Undo. The card and note move together. The selection
outline lives on a separate transparent canvas. Try zooming while the note is open.

## Examples

| Goal | Start here | What to check |
| --- | --- | --- |
| [Draw in Studio](https://agasyanc.github.io/palka/#studio) | [Model](examples/studio/model.js) · [Editor](examples/studio/editor.js) · [Guide](docs/studio.md) | Group objects, edit Bézier handles, copy between boards and [save or reopen a drawing](docs/studio.md#save-and-open-a-drawing). |
| [Try motion](https://agasyanc.github.io/palka/#motion) | [Source](examples/motion.js) · [Guide](docs/animation.md#auto-orientation-and-speed-graph) | Scrub the speed graph, then compare travel and path headings on a return leg. |
| [Try a popover](https://agasyanc.github.io/palka/#popover) | [Source](examples/popover.js) · [Guide](docs/ui.md#popover) | Open near an edge, then dismiss with Escape. |
| [Try command menus](https://agasyanc.github.io/palka/#menus) | [Source](examples/menus.js) · [Guide](docs/ui.md#command-menus) | Navigate a submenu with the arrow keys. |
| [Try paths](https://agasyanc.github.io/palka/#paths) | [Source](examples/paths.js) · [Guide](docs/path.md#interactive-editor) | Draw contours, Shift-click to group vertices, edit handles, split segments and undo gestures. |
| [Try assets](https://agasyanc.github.io/palka/#assets) | [Source](examples/assets.js) · [Guide](docs/assets.md) | Load and unload a PNG, draw on a bitmap and replay an animated texture. |
| [Try pipelines](https://agasyanc.github.io/palka/#pipelines) | [Source](examples/pipelines.js) · [Guide](docs/webgl-pipeline.md) | Compare Canvas and WebGL on one scene with shared controls. |
| [Try shader](https://agasyanc.github.io/palka/#shader) | [Source](examples/shader.js) · [Guide](docs/shader.md) | Compare direct WebGL shading with a shared animated texture. |
| [Try paint](https://agasyanc.github.io/palka/#paint) | [Source](examples/paint.js) · [Guide](docs/paint.md#interactive-editor) | Fit an image, transform a repeating tile or animate a gradient stop. |
| [Try shapes](https://agasyanc.github.io/palka/#shapes) | [Source](examples/shapes.js) · [Guide](docs/editing.md#shape-tool) | Draw a rectangle or ellipse and compare width editing with moving an anchor. |
| [Try history](https://agasyanc.github.io/palka/#history) | [Slider](examples/history.js) · [Node script](examples/history.mjs) | One drag creates a single undo step. |
| [Try layers](https://agasyanc.github.io/palka/#layers) | [Walkthrough](docs/first-editor.md) · [Source](examples/layers/) | Picking, drag, Escape, high DPI, an SVG connector and HTML input share one camera. |
| [Try two local boards](https://agasyanc.github.io/palka/#board) | [Two replicas](examples/board.mjs) · [Design limits](docs/extensions.md#shared-documents) | Undo a local move while preserving the other person's move. |

Run these from the repository root after building:

```sh
node examples/history.mjs
node examples/board.mjs
```

## Use one module with the short name

```js
import { Point } from 'palka/geometry'

const start = new Point(20, 10)
const end = new Point(80, 50)
console.log(start.lerp(end, 0.5)) // x = 50, y = 30
```

For another app, run `npm pack` in the Palka checkout and install the printed
tarball with `npm install /path/to/palka-<version>.tgz`. Import named subpaths such
as `palka/geometry`. There is no package-root entry. For native browser modules,
serve the built files and use an [import map](docs/view.md#import-map).
[Plain JavaScript, Stimulus, React and Vue](docs/first-editor.md#mount-and-unmount)
can all use the same editor function.

## Integrations

| Environment | Guide |
| --- | --- |
| Browser | [Vanilla JavaScript and import maps](docs/integrations.md#native-browser-modules) |
| Bundler | [Vite](docs/integrations.md#vite) · [TypeScript](docs/integrations.md#typescript) |
| Rails | [Importmap](docs/integrations.md#rails) · [Stimulus](docs/first-editor.md#stimulus) |
| Components | [React](docs/first-editor.md#react) · [Vue](docs/first-editor.md#vue) · [Svelte](docs/integrations.md#svelte) |
| Server rendering | [Next.js](docs/integrations.md#nextjs) · [Node.js](docs/integrations.md#nodejs) |

## Module guide

Each name below is a public subpath under `palka/`.

| You need | Read | Modules |
| --- | --- | --- |
| Assets | [Lazy loading, versions, cancellation and ownership](docs/assets.md) | `assets` |
| Paint | [Solid colors, gradients, images and repeating tiles](docs/paint.md) · [ShaderPaint](docs/shader.md) | `paint` |
| WebGL traversal | [Transforms, opacity, ordering and culling](docs/webgl-pipeline.md) | `webgl-pipeline` |
| WebGL 2 | [Device, DPI-aware surfaces and render targets](docs/webgl.md) | `webgl` |
| Canvas paint | [Coordinate transforms and pluggable Canvas sources](docs/paint.md#canvas-paint-registry) | `canvas-paint` |
| Appearance | [Ordered fills, strokes, shared Style and Undo](docs/appearance.md) | `appearance` |
| Shapes | [Shape and linked styles](docs/appearance.md#shapes-and-shared-styles) · [Rectangle, ellipse, directed line and conversion to paths](docs/path.md#parametric-shapes) | `shapes` |
| Editable contours | [Path, PenTool and atomic edits](docs/path.md) | `path` |
| Measurements, paths and snapping | [Data and geometry](docs/data.md) · [Bézier handles](docs/data.md#editing-handles) | `geometry`, `bezier`, `color`, `snapping`, `events` |
| Picking, traversal, caching and drawing | [Scene and rendering](docs/scene.md) | `scene`, `registry`, `rendering`, `canvas`, `canvas-pipeline` |
| Selection, gestures and undo | [Editing](docs/editing.md) | `selection`, `targets`, `hit`, `gizmo`, `tools`, `interaction`, `transform`, `preview`, `history` |
| Versioned serialization | [Codecs, migrations, shared references and unknown data](docs/serialization.md) | `serialization` |
| Copying selections, choosing formats and lazy encoding | [Clipboard](docs/clipboard.md) | `clipboard` |
| System clipboard, editor focus and native fields | [Browser clipboard](docs/clipboard.md#browser-clipboard) | `dom-clipboard`, `clipboard`, `dom`, `input`, `events` |
| IME, mobile text edits and caret positioning | [Text input](docs/text-input.md) | `text-input` |
| Editor sessions and extensions | [Session](docs/session.md) | `session` |
| [Shared editor actions](docs/keyboard.md#shared-editor-actions) | [Keyboard](docs/keyboard.md) | `actions` |
| Keyboard shortcuts, text focus and held keys | [Keyboard](docs/keyboard.md) | `shortcuts`, `dom` |
| Edit keyframes with undo | [Keyframe editing](docs/animation.md#editing-keyframes) · [Insert keys](docs/animation.md#insert-a-key-without-changing-motion) · [Preview with expressions](docs/animation.md#preview-with-expressions) | `keyframes` |
| Drag path and timing handles | [Handle interactions](docs/animation.md#drag-spatial-and-temporal-handles) | `animation-handles`, `keyframes` |
| Move along a cubic at constant speed | [Motion](docs/animation.md#spatial-motion) · [Derivatives](docs/animation.md#direction-and-velocity) · [Velocity](docs/animation.md#sample-velocity) · [Arc lengths](docs/data.md#arc-length-tables) | `motion`, `bezier` |
| Sample keyframes and compose channels | [Animation](docs/animation.md) · [Curves](docs/animation.md#curves-and-easing) · [Channels](docs/animation.md#composing-channels) | `animation` |
| Typed, shared property descriptions | [Properties](docs/properties.md) | `properties` |
| Contextual property sections and scheduling | [Inspector](docs/inspector.md) | `inspector` |
| Messages, recovery actions and connection status | [Notifications](docs/notifications.md) | `notifications`, `events` |
| Panels, dialogs, tabs and accessible controls | [UI components](docs/ui.md#panels-dialogs-and-tabs) | `ui`, `ui.css` |
| Responsive panel layout, saved workspaces and usable canvas bounds | [Workspace layout](docs/layout.md) | `layout` |
| Cameras, pointers, resize and frames | [View and input](docs/view.md) | `camera`, `viewport`, `input`, `dom`, `frame` |

The [extension guide](docs/extensions.md) explains what the application supplies for
WebGL, Skia text, animation, video, collaboration and UI.

## Development

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

Run `npm ci` and `npm test` to build and exercise the public modules.
Run `npm run test:ui` with Google Chrome installed. Then run
`npm run check:package` to install the archive offline in a temporary project and
check its JavaScript imports and TypeScript declarations. Run `npm run pack:npm`
to build and verify the scoped archive for the registry. Change the TypeScript in
`src/core`. Keep browser APIs inside adapters and add a focused test under `test`.
When adding an entry, check its build output, exports, declarations, package files
and import map. Test a clean installation of the tarball before release.

## License

[MIT](LICENSE)

## Origins

Palka grew out of [Typlr](https://typlr.app), a font editor. Its geometry,
selection, transformations, rendering, input and undo systems became the first
building blocks of Palka. Typlr continues to use the library in its editor.
