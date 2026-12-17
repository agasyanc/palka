# WebGL 2 surfaces and resources

[Open Shader](https://agasyanc.github.io/palka/#shader) · [Renderer](../examples/shader-renderer.js) · [Responsive controls](../examples/shader.js) · [Measurements](shader.md#benchmark)

Use `palka/webgl` with an existing WebGL 2 context on an HTML canvas or OffscreenCanvas. The module runs independently of the scene, camera, editor, animation clock and DOM observer. The host chooses context attributes and keeps ownership of the canvas.

For ordered scene traversal, see [WebGLPipeline](webgl-pipeline.md).

## Draw to the screen

This example assumes a canvas with a separate layout container and a WebGL 2 capable browser.

```js
import { WebGLDevice, WebGLSurface } from 'palka/webgl'
import { observeSurface } from 'palka/dom'

const canvas = document.querySelector('canvas')
const gl = canvas.getContext('webgl2', { alpha: false })
if (!gl) throw Error('WebGL 2 unavailable')

const device = new WebGLDevice(gl, { onRestored: draw })
const surface = new WebGLSurface(device)
const stop = observeSurface(canvas.parentElement, size => {
  surface.resize(size)
  draw()
})

function draw() {
  if (!device.available) return
  surface.bind()
  gl.clearColor(0.08, 0.1, 0.2, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
}

function unmount() {
  stop()
  device.dispose()
}
```

Pass `{ css: false }` as the second resize argument when CSS controls layout. Shader observes its canvas with an explicit CSS aspect ratio to avoid feedback from pixel dimensions. Supply [surface metrics](view.md#surface-dimensions) directly for workers or fixed exports. Keep pointer coordinates and the camera in logical units. Use the actual pixel ratios for screen-space effects. A 101 × 37 logical surface at 1.25× rounds to 126 × 46 pixels.

`surface.bind()` selects the default framebuffer and sets the viewport to the actual drawing buffer dimensions. Both surface and target binds change the read and draw framebuffer bindings. The caller manages clears, scissor, blending, active texture units, programs and other state.

## Render an intermediate pass

```js
const tile = device.createTarget(128, 128)

function renderFrame(seconds) {
  if (!device.available) return
  tile.bind()
  drawEffect(seconds)
  surface.bind()
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, tile.texture)
  drawShapes()
  gl.bindTexture(gl.TEXTURE_2D, null)
}
```

Supply your own draw functions. The [Shader example](../examples/shader-renderer.js) includes both programs, uniforms and instanced draws. Draw into the target first and sample from a different framebuffer to avoid a feedback loop.

- `WebGLRenderTarget` uses one RGBA8 texture with linear filtering and clamped edges, without depth, stencil or multisampling. Dimensions are positive integer pixels. `byteLength` counts the color storage only.
- `tile.resize(width, height)` keeps the texture for the same dimensions. A changed size allocates and checks the replacement before releasing the old one. Budget for both during resize. Bind again after resize and read the current `tile.texture` before sampling.
- Call `tile.dispose()` to release it early. Targets from `device.createTarget()` also belong to the device. If constructing a standalone target directly from a context, manage disposal and reconstruction yourself.

## Programs and ownership

```js
const program = device.createProgram({ vertex, fragment })
const positions = device.createBuffer()
const atlas = device.createTexture()
// Upload data with the WebGL 2 API. Release unused resources early.
device.deleteBuffer(positions)
device.deleteTexture(atlas)
```

Use trusted shader sources. Programs are cached by both source strings until device disposal or context loss. Keep changing values in uniforms. Store the linked program and uniform locations outside the frame loop. Device-created buffers and textures are raw handles. Use device deletion methods for these handles. The host releases resources it creates directly through GL.

## Context loss and recovery

1. The device requests restoration on context loss, invalidates owned targets and clears its resource tracking. Stop scheduling frames in `onLost`.
2. Keep the document, time, camera, shader sources and asset IDs outside GPU storage. Discard old locations, handles and extension objects.
3. In `onRestored`, recreate programs, reacquire locations and extensions, upload source data and rebuild targets. Redraw the current frame. The same surface can bind again.
4. On unmount, stop observers and playback. Call `device.dispose()` to remove listeners and release remaining resources. Disposal is idempotent and leaves the host context alive.

Restoration can fail. The [gallery](../examples/shader.js) disables playback while unavailable and displays an error on initialization failure. A full editor can keep editing through a separate Canvas 2D layer.
