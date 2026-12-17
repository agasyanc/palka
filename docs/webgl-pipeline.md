# One scene, two rendering pipelines

[Open Pipelines](https://agasyanc.github.io/palka/#pipelines) · [Example source](../examples/pipelines.js) · [WebGL resources](webgl.md) · [Benchmark](../scripts/benchmark-pipelines.mjs)

The gallery sends the same scene and camera snapshot to Canvas 2D and WebGL 2. Try **Reverse order** and watch the overlaps change. **Opacity** controls the parent of each fan. **Rotation** turns each group around its own pivot. Pan and zoom, then toggle **Cull offscreen panes**. The counters show how many panes reach each renderer. Visible pixels should stay the same when only culling changes.

## Integrate a pass

Install separate handlers for the same node type. The following example assumes the host supplies the scene, prepared surfaces, view, node class and the two renderers. Import the [full example](../examples/pipelines.js) for working shaders and surface setup.

```js
import { CanvasPipeline } from 'palka/canvas-pipeline'
import { WebGLPipeline, WebGLRenderContext } from 'palka/webgl-pipeline'

const options = {
  opacity: (_, node) => node.opacity ?? 1,
  visible({ view }, node) {
    if (!view.rect || node.children.length) return true
    const box = node.world_visual_bbox
    return !box || view.rect.intersects(box)
  }
}
const canvas = new CanvasPipeline(options)
const gpu = new WebGLPipeline(options)
canvas.register(Pane, canvasRenderer)
gpu.register(Pane, webglRenderer)

function draw(scene, view, canvasSurface, gpuSurface) {
  if (!view.width || !view.height) return
  scene.root.updateWorldMatrix()
  canvas.render({ ctx: canvasSurface.beginFrame(view.matrix), view }, scene.root)
  const { device, metrics } = gpuSurface
  if (!device.available) return
  gpuSurface.bind()
  const { gl } = device
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gpu.render(new WebGLRenderContext(device, view, metrics), scene.root)
}
```

- **State.** The pipeline multiplies the parent matrix by each local matrix. The context starts with the camera matrix, so its current matrix already maps node coordinates to logical screen pixels. Pass it to [clipMatrix](view.md) with logical view width and height. The surface sets the viewport in physical pixels. Applying the camera or pixel ratio twice misaligns the passes.
- **Scope.** Renderers borrow the context for the duration of a call. Traversal restores the matrix reference and opacity even on exceptions. Treat matrices as read-only. Copy values for deferred commands. For custom targets a structural context with just a Matrix and numeric opacity also works.
- **Visibility.** Filtering runs in the parent frame before applying the node transform. A rejected node skips its whole subtree. Use conservative world bounds including strokes, handles and effects. The gallery can skip a whole fan because its bounds enclose every descendant. Keep unknown bounds visible. This is branch culling. Partial shapes still rely on viewport clipping.
- **Alpha.** A parent multiplier affects each descendant draw. With premultiplied blending, output RGB multiplied by the final alpha. Overlapping descendants accumulate opacity. For isolated group opacity, draw the group to a [render target](webgl.md) and composite the result once.
- **Order.** Default traversal draws a node then its children in sibling order. Groups without handlers still contribute transforms. A custom renderNode callback takes over dispatch and descent. Direct draw skips traversal and uses the current state.
- **Batching.** The existing BatchRenderer contract combines compatible adjacent leaves. A handler with `batchTransforms = 'local'` must apply every leaf transform itself. Other handlers can batch only identity transforms. An opacity callback disables this shortcut. The example uses one draw per pane.
- **Ownership.** The host selects the framebuffer, viewport, clears and blend policy. The pipeline does not reset GL state between handlers. Each pass owns its programs and uniform locations. On context restoration the example replaces only the WebGL handler. Canvas can continue rendering during context loss.

## Measurements

Run `npm run build` then `node scripts/benchmark-pipelines.mjs` with Chrome installed. A 768 × 768 buffer displays nested groups of 12 translucent panes. Zoomed rows use the same 4× camera with culling disabled or enabled. Scene construction, world transform updates and shader compilation happen before measurement.

| Panes | Camera | Draws | Canvas 2D (ms) | WebGL 2 (ms) |
| ---: | --- | ---: | ---: | ---: |
| 12 | Full | 12 | 0.375 | 1.875 |
| 1,200 | Full | 1,200 | 4.450 | 3.425 |
| 1,200 | Zoom | 1,200 | 3.900 | 4.075 |
| 1,200 | Zoom with culling | 84 | 0.925 | 2.475 |
| 10,800 | Full | 10,800 | 31.500 | 20.875 |
| 10,800 | Zoom | 10,800 | 26.025 | 20.850 |
| 10,800 | Zoom with culling | 768 | 2.550 | 3.325 |

Wall milliseconds per frame on Chrome 159, ANGLE Metal, Intel Iris Plus Graphics 655. Median of three runs, each using three warm-up groups and eleven measured groups of four slightly shifted frames with alternating backend order. Each group ends with one synchronous pixel readback. The readback adds overhead and can affect Canvas acceleration. These numbers include JavaScript and synchronization, exclude presentation and do not predict playback FPS. Profile real content before choosing a backend.

Canvas was faster on the smallest scene. WebGL was faster with all 10,800 panes visible. Rejecting offscreen branches at 4× zoom saved more time than switching backends. Rasterization differs around antialiased edges. The browser test compares flat pixels within four levels per channel and checks that enabling culling leaves the WebGL image unchanged.
