# Shader paint

[Open Shader](https://agasyanc.github.io/palka/#shader) · [Controls](../examples/shader.js) · [WebGL 2 renderer](../examples/shader-renderer.js) · [Benchmark](../scripts/benchmark-shader.mjs)

Press **Play** or scrub **Time** to pause at a specific frame. Switch **Rendering** between **Direct** and **Shared texture**. Change **Shapes**, **Detail** and **Scale** to see how much work the shapes can share. The example starts paused. [WebGLSurface](webgl.md) follows the displayed size and pixel density. The shared tile rounds up to whole pixels, so fractional cell sizes can introduce filtering differences. Increasing the count shrinks each tile. The benchmark below keeps the tile size fixed instead.

## Document contract

```js
import { ShaderPaint } from 'palka/paint'
import { Appearance, Fill, Stroke, Style } from 'palka/appearance'

const paint = new ShaderPaint({
  shader: 'ribbons', version: 1,
  parameters: { scale: 3, detail: 6 },
  space: 'bounds'
})
const style = new Style(new Appearance([
  new Fill({ id: 'body', paint }),
  new Stroke({ id: 'edge', width: 3, paint })
]))
const larger = paint.withParameter('scale', 5)
```

A document names a trusted effect and its positive integer version (default 1). The application maps this pair to a renderer implementation and validates its own parameter schema. Never compile code supplied by a document. Choose a fallback or show an unsupported effect when the renderer has no match. The example implements only ribbons v1 in bounds space. CanvasPaint has no built-in shader adapter.

- Parameters can be finite numbers, booleans, nonempty finite number arrays, points or Palka Color instances. The effect defines units, vector lengths and color encoding.
- Optional `inputs: { mask: 'logo' }` maps a sampler name to a resource ID. Resolve it through [Assets](assets.md) in the adapter. Keep GPU handles and decoded resources in the renderer.
- The default `bounds` space maps normalized coordinates to the object box. Use `local` for object units. Apply the inverse [paint transform](paint.md) when sampling. The example already receives normalized coordinates.
- Bindings are immutable snapshots. `with({ parameters })` replaces the whole map. `withParameter` edits one entry. Equal edits return the original paint. Update a linked Style inside a Transaction for undoable edits.

## Animate a parameter

```js
import { Property, ValueType } from 'palka/properties'
import { Track, PropertyAddress, EvaluationContext } from 'palka/animation'

const scale = new Property('scale', ValueType.number, p => p.parameters.scale)
const address = new PropertyAddress('brand', scale, {
  path: ['appearance', 'body', 'paint', 'parameters']
})
const track = new Track(address, [{ time: 0, value: 3 }, { time: 2, value: 5 }])
const frame = new EvaluationContext(0, [track])
const at = seconds => paint.withParameter('scale', frame.at(seconds).read(address, paint))
```

Use a stable style or object ID for the address. Evaluate once per shared style per frame. The example passes time directly to a uniform for the eight-second loop. Both approaches allow seeking and offline rendering without writing history on each frame.

## Choosing a rendering strategy

**Direct** shades an instanced grid in one draw. **Shared texture** renders the effect once per frame to an RGBA8 framebuffer, then samples it in a second instanced draw with the same shape masks. The two passes stay on the GPU. The example reuses the allocation and regenerates pixels even when replaying a frame.

Share a tile only when the effective inputs match. Include effect version, evaluated parameters, time for animated effects, resource revisions, coordinate mapping, resolution and color format in any cross-frame cache key. Screen-space noise, per-object lighting or different local transforms can prevent reuse. Separate caches by graphics context and rebuild on context restoration. One 128 × 128 RGBA8 tile uses 64 KiB of pixel storage before driver overhead.

## Benchmark

Run `npm run build` then `node scripts/benchmark-shader.mjs` with Chrome installed. Each instance occupies 128 × 128 pixels. Both paths cover the entire cell and apply the mask after shading. Compare columns within a row. Larger counts also have larger drawing buffers.

The following measurements compare the original standalone renderer with the [WebGL module](webgl.md) in the same context. To repeat a migration comparison, save the previous standalone renderer first and run `node scripts/benchmark-shader.mjs /path/to/previous.js`. It must export a compatible `createRenderer(gl)`. With no argument, the script tests just the current renderer.

GPU milliseconds per frame on Chrome 159, ANGLE Metal, Intel Iris Plus Graphics 655. Each entry is the median of three runs. Each run takes the median of 15 groups of four animated frames per variant after warm-up. The script reverses variant order on alternating groups. The texture time includes regeneration on every frame. Compilation, initial allocation and presentation are excluded. GPU queries do not measure JavaScript overhead.

| Iterations | Shapes | Direct before | Direct now | Shared before | Shared now |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 0.0305 | 0.0308 | 0.0943 | 0.0945 |
| 1 | 8 | 0.1053 | 0.1050 | 0.1262 | 0.1266 |
| 1 | 32 | 0.3663 | 0.3701 | 0.2401 | 0.2428 |
| 1 | 128 | 1.2912 | 1.2908 | 0.6307 | 0.6265 |
| 8 | 1 | 0.0413 | 0.0415 | 0.1038 | 0.1044 |
| 8 | 8 | 0.1870 | 0.1868 | 0.1399 | 0.1374 |
| 8 | 32 | 0.6983 | 0.6980 | 0.2506 | 0.2499 |
| 8 | 128 | 2.5126 | 2.6186 | 0.6364 | 0.6486 |

Direct won for one shape. Sharing won at 32 and 128. At eight shapes the best mode depended on effect complexity. The dense 128-shape direct median rose by 4.2%. Runs varied, so profile the target hardware before choosing a cutoff. Rasterizing only the occupied geometry could reduce direct shading cost.

The script uses [WebGL GPU timer queries](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/) and discards disjoint pairs. Without the extension it labels wall time separately and includes a one-pixel readback per batch. These timings measure different workloads.
