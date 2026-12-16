# Sampling animated properties

[Palka](../README.md) · [Properties](properties.md) · [Integration](integrations.md)

Read two times from the same model for a thumbnail and a main view. The optional
animation entry has no DOM, renderer, timer or playback loop. A static editor can
keep using just the properties entry.

- [Fade a picture and switch visibility](#fade-a-picture-and-switch-visibility)
- [Choosing an interpolator](#choosing-an-interpolator)
- [Curves and easing](#curves-and-easing)
- [Spatial motion](#spatial-motion)
- [Drag spatial and temporal handles](#drag-spatial-and-temporal-handles)
- [Insert a key without changing motion](#insert-a-key-without-changing-motion)
- [A custom type and an instance path](#a-custom-type-and-an-instance-path)
- [Composing channels](#composing-channels)
- [Custom sources and frame inputs](#custom-sources-and-frame-inputs)
- [Expressions and base values](#expressions-and-base-values)
- [Identity and lifetime](#identity-and-lifetime)
- [Editing keyframes](#editing-keyframes)
- [Preview with expressions](#preview-with-expressions)
- [One gesture for several tracks](#one-gesture-for-several-tracks)

## Fade a picture and switch visibility

The examples use the short import map names. With the scoped npm package, use
`@agasyanc/palka/properties` and `@agasyanc/palka/animation`.

```ts
import { Properties, ValueType } from 'palka/properties'
import { PropertyAddress, Track, EvaluationContext } from 'palka/animation'

const schema = new Properties<{ opacity: number, visible: boolean }>()
const opacity = schema.define('opacity', ValueType.number, p => p.opacity)
const visible = schema.define('visible', ValueType.boolean, p => p.visible)
const picture = { opacity: 0.8, visible: true }

const alpha = new PropertyAddress('photo-7', opacity)
const shown = new PropertyAddress('photo-7', visible)
const fade = new Track(alpha, [
  { time: 0, value: 0 },
  { time: 2, value: 1 }
])
const show = new Track(shown, [
  { time: 0, value: false },
  { time: 1, value: true }
])

const preview = new EvaluationContext(0.5, [fade, show])
const thumbnail = preview.at(1.5)
preview.read(alpha, picture)    // 0.25
thumbnail.read(alpha, picture)  // 0.75
preview.read(shown, picture)    // false
thumbnail.read(shown, picture)  // true
opacity.get(picture)            // 0.8
```

All times use the same application-defined unit. Keys are sorted once. Sampling
uses binary search and holds the nearest endpoint outside the range. Exact key
times return the key value. A single key is constant. Omit a track to read
the live base property. Empty tracks, duplicate times, nonfinite times and
duplicate tracks at one address throw.

## Choosing an interpolator

For each interval the first applicable rule wins.

1. The starting key's `interpolator`.
2. The explicit third argument to `new Track(address, keys, interpolator)`.
3. The property's [value type mixer](properties.md#standard-types-and-custom-mixing).
4. Hold until the next key.

Continue the fade example. Hold the first interval, then fade linearly.

```ts
import { Interpolator } from 'palka/animation'

const pause = new Track(alpha, [
  { time: 0, value: 1, interpolator: Interpolator.step<number>() },
  { time: 1, value: 0 },
  { time: 2, value: 1 }
])
pause.sample(0.5) // 1
pause.sample(1.5) // 0.5
```

To hold every interval pass `Interpolator.step<number>()` as the third
argument. A custom type without `mix` still holds, even if its ID is
`number`. Choose `ValueType.number` for the shared linear default.

The track resolves its default at construction. Each channel uses its own
type. Expressions receive the sampled result, including fractional values.
`KeyframeEditor` uses the same defaults for newly created tracks. An explicit
editing rule overrides the type for new tracks. Later edits preserve that choice.

### Optional interpolator derivatives

A mixer can report the change in value per unit of **progress**. The caller
accounts for duration and easing separately. Supply `derivative` only when
the value type can represent that change, including negative components.

```ts
import { Interpolator } from 'palka/animation'

const quadratic = new Interpolator<number>({
  mix: (a, b, p) => a + (b - a) * p * p,
  derivative: (a, b, p) => 2 * (b - a) * p
})
const slope = quadratic.derivative?.(0, 10, 0.25) // 5
```

The options object also accepts [split](#insert-a-key-without-changing-motion).
Existing calls to `new Interpolator(mix)` and `new Interpolator(mix, split)`
keep working. The standard number mixer supplies `to - from` automatically,
including tracks that inherit `ValueType.number.mix`. Custom rules can omit
the derivative. Return `null` at a point where no finite derivative exists.

The [velocity helper](#sample-velocity) uses this contract for 2D tracks.
Other consumers can use the derivative directly. The animation entry has no
dependency on geometry or motion.

## Curves and easing

A curve maps local time to progress. An interpolator uses that progress to
mix two values. Set `curve` on the **starting key** of each interval. Omit
it for linear time. Each channel can choose its own timing.

```ts
import { Property, ValueType } from 'palka/properties'
import { Curve, Interpolator, PropertyAddress, Track } from 'palka/animation'

const x = new Property('x', ValueType.number, (node: { x: number }) => node.x)
const position = new PropertyAddress('card', x)
const slide = new Track(position, [
  { time: 0, value: 0, curve: Curve.easeInOut },
  { time: 2, value: 100, interpolator: Interpolator.step<number>() },
  { time: 3, value: 120, curve: t => t * t },
  { time: 5, value: 200, curve: Curve.bezier(0.25, 1.5, 0.75, 1.5) },
  { time: 7, value: 300 }
])

slide.sample(1)   // 50, halfway through ease-in-out
slide.sample(2.9) // 100, hold until the next key
slide.sample(3)   // 120, exact key
slide.sample(4)   // 140, one quarter of the distance
slide.sample(6)   // 325, overshoot
slide.sample(7)   // 300, exact endpoint
```

| Curve | Use |
| --- | --- |
| `Curve.linear` | Unchanged progress. Omitting the curve avoids a function call. |
| `Curve.ease` | Accelerate briefly and decelerate gradually. |
| `Curve.easeIn` / `Curve.easeOut` | Start slowly or finish slowly. |
| `Curve.easeInOut` | Symmetric acceleration and deceleration. |
| `Curve.bezier(x1, y1, x2, y2)` | Customize the two control points. |
| `new Curve(t => t * t)` | Reuse a pure function across intervals or outside a track. |

Call `Curve.easeIn.evaluate(0.5)` directly for progress at half time. The
endpoints are fixed at (0, 0) and (1, 1). For a cubic Bézier, Palka solves
the horizontal coordinate for time, then reads the vertical coordinate.
Both control X values must be in [0, 1]. Y can overshoot in either direction.
All coordinates, times and returned progress values must be finite.

- `evaluate` returns 0 at or before the start and 1 at or after the end.
  Inside the interval, progress can leave [0, 1]. A mixer decides how to
  handle that progress. For numeric properties, overshoot reaches expressions
  before [output constraints](#normalization-order).
- Exact keys and Hold skip curve evaluation. This also applies to implicit
  Hold on types without a mixer. Use a numeric or custom mixer for easing.
- A function supplied on a key is wrapped once at track construction. Read
  `slide.keys[3].curve?.controls` for the frozen Bézier tuple. Store the tuple
  or a registered function ID in a document. Keep application code out of it.
- Use [`insertKey(time)`](#insert-a-key-without-changing-motion) to preserve
  the curve. Use `withKey(time, value)` to set a new value.

## Spatial motion

Use `Motion.cubic(outgoing, incoming)` from the optional `palka/motion`
entry. Both handles are offsets in scene units. The first control point is
the start plus the outgoing handle. The second is the end plus the incoming
handle. The example moves a card over an arch in two seconds.

```ts
import { Point } from 'palka/geometry'
import { Property, ValueType } from 'palka/properties'
import { Curve, PropertyAddress, Track } from 'palka/animation'
import { Motion } from 'palka/motion'

const position = new Property('position', new ValueType<Point>('point'),
  (card: { position: Point }) => card.position)
const address = new PropertyAddress('card', position)
const from = new Point(0, 0)
const to = new Point(100, 0)
const arc = Motion.cubic(new Point(0, 100), new Point(0, 100))
const move = new Track(address, [
  { time: 0, value: from, interpolator: arc, curve: Curve.linear },
  { time: 2, value: to }
])

move.sample(1)                 // Point(50, 75)
arc.table(from, to).length     // 200 scene units
move.insertKey(0.5).sample(1)  // Point(50, 75)
```

| Mode | Meaning of progress 0.25 |
| --- | --- |
| `distance` (default) | Travel a quarter of the total arc length. With linear time the example covers 100 scene units per second. |
| `parameter` | Evaluate the cubic at parameter 0.25. Speed depends on handle placement. |

Pass `{ parameterization: 'parameter' }` as the third argument to
`Motion.cubic` for direct parameter sampling. Replace `Curve.linear` with
`Curve.easeInOut` for a slow start and finish along the same path. Easing
maps local time to progress before the motion interpolator runs. In distance
mode overshoot continues along the endpoint tangent, using the first
nonzero handle direction or the chord. Parameter mode extrapolates the
cubic polynomial.

### Direction and velocity

The [spatial motion example](#spatial-motion) takes two seconds. Use a
timing curve to map local time to progress. The path tangent gives a
heading for increasing progress. Velocity also accounts for easing and
duration. The two directions are opposite while easing runs backwards.

```ts
const duration = 2
const elapsed = 1
const t = elapsed / duration
const easing = Curve.easeInOut
const progress = easing.evaluate(t)
const tangent = arc.tangent(from, to, progress)
const delta = arc.derivative(from, to, progress)
const rate = easing.derivative(t)
const velocity = delta && rate !== null
  ? delta.multiply(rate / duration)
  : null
const speed = velocity?.length() // scene units per second
const pathAngle = tangent?.angle()
const travelAngle = speed ? velocity?.angle() : undefined
```

| Method | Meaning |
| --- | --- |
| `Curve.derivative(t)` | Progress per unit of normalized time. The slope can be negative. At 0 and 1 use the inside limit. Outside [0, 1] the clamped curve is constant. A vertical tangent returns `null`. |
| `arc.tangent(from, to, progress)` | [Unit path direction](data.md#cubic-tangents) or `null` if undefined. |
| `arc.derivative(from, to, progress)` | Position change per unit of progress. In distance mode this is the tangent times total length. In parameter mode this is the polynomial derivative. |

Distance mode reuses the arc length table. The derivative describes ideal
arc length motion, with the same numerical lookup used to locate the
tangent. Beyond the endpoints it follows the same straight extension as
`mix`. Parameter mode continues along the polynomial. At a sharp reversal
the distance derivative is `null` while the parameter derivative is zero.
A constant path has zero derivative in both modes.

Bézier easing uses the analytic ratio of vertical to horizontal derivatives.
For a custom function pass an optional slope, e.g.
`new Curve(t => t * t, t => 2 * t)`. Otherwise Palka estimates it with
a step of 0.00001 in local time, using one-sided samples near the ends.
Use smooth functions with endpoints 0 and 1 for numerical estimates.

Use each split interval's own endpoints, easing and duration. For retained
`key.domain` intervals use the original domain. At a corner choose which
side to sample. Hold has no continuous velocity across a jump. These
calculations describe one interval before channel overrides, expressions
or parent transforms. The host chooses how to orient a stopped object.

### Sample velocity

Use `velocityAt` from `palka/motion` to compute 2D velocity. It accepts a position track
or a function of time returning any object with numeric `x` and `y`. The result
is a `Point` in coordinate units per time unit, or `null` when the requested
side cannot be sampled. Choose a positive finite `step` in your own time
units. For the [two-second example](#spatial-motion) try one millisecond.

```ts
import { velocityAt } from 'palka/motion'

const startVelocity = velocityAt(move, 0, { step: 0.001 }) // (0, 100)
const exact = velocityAt(move, 1, { step: 0.001, method: 'analytic' })
const estimate = velocityAt(move, 1, { step: 0.001, method: 'numeric' })
const keyed = move.insertKey(1)
const incoming = velocityAt(keyed, 1, { step: 0.001, side: 'incoming' })
const outgoing = velocityAt(keyed, 1, { step: 0.001, side: 'outgoing' })
```

| Method | Behavior |
| --- | --- |
| `auto` (default) | Use the chain rule when the interval's mixer and easing both supply derivatives. Otherwise sample the position numerically. |
| `analytic` | Skip numerical sampling. Return `null` when the required derivatives are unavailable, including for callbacks. |
| `numeric` | Force the previous finite-difference behavior even for a differentiable track. |

The same options work across modes. Only numerical sampling uses the
required positive `step`. A known singularity returned by the analytic
path stays `null` in auto mode. At a reversal a central difference can
instead suggest zero velocity. Use `numeric` explicitly to inspect that
estimate. A held interval has zero velocity even in strict analytic mode.

`Curve.hasAnalyticDerivative` is true for linear and Bézier easing and for
custom functions with an explicit derivative. A custom function without a
slope still supports `curve.derivative(t)` via estimation. In auto mode
Palka samples the whole position in that case, using the caller's step.
The analytic path respects per-key rules and the original duration of
[retained domains](#insert-a-key-without-changing-motion).

- Pass the track directly to respect its keys. At a join the default is
  outgoing, except at the last key or explicit end where it is incoming.
  Outside the key range the track is constant, giving zero velocity.
  A one-key track is stationary.
- Both sides use increasing time. At a Hold jump the result describes the
  chosen interval's limiting velocity. The held side returns zero. The
  instantaneous jump itself has no finite velocity.
- A callback hides its keys. Supply `start` and `end` for the continuous span
  containing the requested time. For composed motion use the nearest breaks
  across **all** contributing sources. A hidden jump inside a sampling
  window can produce a false speed spike. A callback can also sample a
  procedural source or transform positions into world coordinates.
- In numeric mode two samples estimate the central difference. At a boundary or with
  `side`, three interior samples estimate a one-sided slope. The step
  shrinks to fit short intervals. The result is `null` outside explicit
  bounds, on an empty interval or if distinct sample times cannot be
  represented. Invalid options and nonfinite velocity raise `RangeError`.
- Use a deterministic sampler. Probe the same motion at half the step
  to check accuracy. Very small steps amplify rounding and quantization.

#### Velocity after channels and expressions

Continue [Composing channels](#composing-channels). Here an expression adds
a vertical drift. Each neighboring frame evaluates the same channel overrides
and formula. The original frame, playhead and model stay unchanged.

```ts
import { Expression } from 'palka/animation'
import { velocityAt } from 'palka/motion'

const drift = new Expression(y.address(whole), (value, ctx) => value + 3 * ctx.time)
const view = new EvaluationContext(1, [motion, horizontal], { expressions: [drift] })
const at = (time: number) => view.at(time).compose(whole, card, point)
const v = velocityAt(at, view.time, { step: 0.001, start: 0, end: 2 })
// Approximately (5, 33) including the horizontal override and vertical drift.
```

For a [custom source](#custom-sources-and-frame-inputs), use the same
pattern with `view.at(time).read(address, target)` when no channels need
assembly. Each frame shares the environment. If an external input varies
over time, expose that variation through a time-dependent source.

#### Cost of velocity sampling

Run `npm run build` then `node scripts/benchmark-velocity.mjs` in a checkout.
The script compares the same track at 20,001 times over two seconds,
including endpoints, with a 0.001 second step. It rotates method order
and reports the median of nine runs after three warmups. Add `--sources`
to measure direct derivatives, callbacks and frame evaluation as well.

Example on Node 22.15.1, macOS x64. Times are milliseconds per pass.
The last column reports the maximum numeric velocity error in scene units
per second. The first four cases use a single cubic. The last uses a
piecewise linear position track with a custom derivative and 10,001 keys.

| Path and easing | Auto | Analytic | Numeric | Max error |
| --- | ---: | ---: | ---: | ---: |
| Parameter, linear | 4.49 | 4.39 | 10.11 | 0.00269 |
| Parameter, ease-in-out | 8.97 | 8.82 | 14.01 | 0.00158 |
| Distance, linear | 8.01 | 7.95 | 13.36 | 0.00719 |
| Distance, ease-in-out | 11.16 | 10.79 | 16.42 | 0.01722 |
| 10,001 keys | 7.61 | 7.51 | 28.96 | 0.0000001541 |

Auto and analytic share the same computation on these tracks. Timings
depend on the machine, runtime and evaluation cost of your document.
Use a callback for the composed result when channels or expressions alter
the movement. Passing the underlying track bypasses those changes.

### Auto-orientation and speed graph

Open **Motion** in the [gallery](https://agasyanc.github.io/palka/#motion)
or [run the checkout locally](../README.md#examples) and visit
[the local demo](http://127.0.0.1:8080/#motion).
The [complete example](../examples/motion.js) uses SVG and native controls.
Drag the graph or use the time slider with the arrow keys, Home and End.
Play starts at the displayed time. Scrubbing pauses playback.

| Profile | What to inspect |
| --- | --- |
| Ease | The plane starts and ends at rest. Speed peaks halfway through the flight. |
| Stop | From 1.50 to 2.50 seconds the speed is zero. Seek into the pause from either side. |
| Reverse | At 2 seconds switch Face between Travel and Path. The headings differ by 180° at the same position and speed. |
| Overshoot | At 2.40 seconds the plane reaches 108% progress along the endpoint tangent. It returns to the destination by 4 seconds. |

The curve maps four seconds to progress. A position track uses a distance-based
cubic. A custom velocity source calls `velocityAt(track, time, { step: 0.001 })`.
An `Expression` on rotation reads the velocity from that same frame. The
readout reuses the cached vector. Neither rotation nor position is baked into
the model.

- **Travel** adds the direction of the velocity to the base rotation. At rest
  it uses the forward path tangent. This policy gives the same answer when
  seeking, playing backward through samples or exporting independent frames.
- **Path** always uses the forward tangent. **Fixed** keeps the base rotation.
  The example draws directly in SVG coordinates, so positive Y points down.
- The graph samples the magnitude of the same velocity source every 10 ms,
  including both endpoints. It is built once per profile. Its vertical range
  follows the displayed peak. The cursor and plane use the exact playhead
  time, independent of graph resolution. A return leg still has positive
  speed. The direction is shown separately.
- The one-second pause is a flat part of the timing function with continuous
  position. A discontinuous Hold key has different [boundary rules](#sample-velocity).

The profile definitions, rest policy, drawing and playback controls live in
the example. Another editor can change them without modifying Palka.

### Editing and playback

- `arc.segment(from, to)` exposes the cubic for a path overlay. In distance
  mode `arc.table(from, to)` lazily caches an [ArcLengthTable](data.md#arc-length-tables)
  per endpoint pair. Reuse the motion and endpoint objects while sampling.
  The handles are copied at construction. Create a new motion to edit them.
- Use [channel composition](#composing-channels) to replace X or Y after
  sampling. The speed guarantee applies to the original path. Overriding a
  coordinate or applying a formula can change the displayed speed.
- [Insert a key](#insert-a-key-without-changing-motion) to get two editable
  cubics. The incoming handle at the join belongs to the **previous**
  key's interpolator. The outgoing handle belongs to the **inserted** key.
- Save the two offsets, parameterization and optional domain with the keys.
  Rebuild points as `Point` instances on load. The cache is derived data.
- Browser import maps for this example need `motion`, `bezier`, `geometry`,
  `properties` and `animation`. For the scoped package replace the
  `palka/` prefix with `@agasyanc/palka/`.

### Edit one side of a split

Continue the example above. Drag the incoming handle at 0.5 seconds and
commit the new offset relative to the inserted position.

```ts
import { CubicMotion } from 'palka/motion'
import { KeyframeEditor } from 'palka/keyframes'
import { History } from 'palka/history'

const history = new History()
const editor = new KeyframeEditor(history, [move])
editor.seek(0.5)
editor.insertKey(address)
const split = editor.track(address)!
const left = split.keys[0]
const path = left.interpolator
if (!left.domain && path instanceof CubicMotion) {
  const offset = new Point(-12, 8)
  const edited = Motion.cubic(path.outgoing, offset, {
    parameterization: path.parameterization
  })
  const preview = split.withInterpolator(left.time, edited)
  preview.sample(0.25) // draw the proposed change
  editor.setInterpolator(address, left.time, edited) // one undo step
}
```

Discard the preview on cancel. Both operations take the **start time** of
the interval and retain its timing curve. To edit the other side, replace
the outgoing offset on the key at 0.5. The other interval stays unchanged.
The edit itself can change speed and tangent continuity. For linked handles
see [editing handles](data.md#editing-handles).

For direct subdivision call `arc.split(from, to, progress)`. Pass the eased
fraction, e.g. `Curve.easeIn.evaluate(0.25)`. Use `arc.mix(from, to, progress)`
for the shared position. The result is a pair of motions or `null` outside
the open interval (0, 1). Nonfinite progress throws. Distance mode inverts
the arc length table first. Both modes use de Casteljau subdivision and
preserve the geometric path. Each half builds its own distance table on
demand, so sampled positions and velocities can differ slightly due to
numerical approximation.

## Drag spatial and temporal handles

Use the optional `palka/animation-handles` entry when you need interactive
editing. Playback and key insertion work independently. For a graph editor,
a path overlay and a numeric inspector, the same interaction can accept
offsets from three different input devices or controls.

This example continues [Spatial motion](#spatial-motion) with the original
`move` and `address`. The middle key is at 1 second. The playhead can be
elsewhere so you can watch the effect of the drag on the object.

```ts
import { editSpatialHandle, editTemporalHandle } from 'palka/animation-handles'
import { InteractionController } from 'palka/interaction'
import { KeyframeEditor } from 'palka/keyframes'
import { History } from 'palka/history'

const history = new History()
const editor = new KeyframeEditor(history, [move.insertKey(1)])
editor.seek(0.5)
const drag = new InteractionController<Point>()

const spatial = editSpatialHandle(editor, address, 1, 'outgoing', 'mirrored')
if (spatial) {
  drag.begin(spatial)
  drag.update(new Point(20, -8)) // replace the offset on each pointer move
  const path = editor.previewTrack(address)!
  path.sample(0.5)              // preview on the preceding interval
  path.sample(1.5)              // preview on the following interval
  drag.commit()                 // pointer up
  history.undo()                // restore both handles
}

const timing = editTemporalHandle(editor, address, 1, 'incoming', 'aligned')
if (timing) {
  drag.begin(timing)
  drag.update(new Point(-0.2, 0.1)) // left control at (0.8, 1.1)
  drag.cancel()                      // Escape or lost pointer capture
}
```

| Input | Coordinates relative to the selected key |
| --- | --- |
| Spatial | Subtract the keyed position from the pointer in path coordinates. Each half retains its own distance or parameter mode. |
| Temporal | Use local time and progress per interval. Incoming starts at (1, 1), outgoing at (0, 0). X offsets clamp to [-1, 0] or [0, 1] respectively. Y is unrestricted for overshoot. |

- `free` (default) changes one side. `mirrored` negates the offset.
  `aligned` preserves the opposite length unless its time handle would
  leave the interval, in which case it shortens along the same ray.
  The modes apply in the coordinates above. Equal local slopes can produce
  different velocities when durations or value spans differ.
- Both helpers return `null` for unavailable keys, busy editors, Hold and
  restricted intervals. Linked modes require both sides. Spatial edits
  require cubic motion. Timing edits accept Bézier easing or linear timing
  (initial controls at one and two thirds). Opaque functions stay intact.
- Every update starts from the original pair. Returning to the original
  offset or cancelling adds no history entry. Changing the playhead
  invalidates the draft. On `preview`, read `editor.previewTrack(address)`
  for overlays and `editor.frame()` for evaluation including expressions.
  On `change`, read `editor.track(address)` for the committed result.
  Captured frames keep their previous values.

### Where editor policy belongs

Palka computes the handles and owns the draft and history boundary.
The application chooses which keys are editable, the link mode for each
gesture, selection, hit testing, screen transforms, snapping and shortcuts.
Keep preferences in your own document or tool. No DOM or timeline is required.

For a graph in seconds and units per second, convert the desired tangent
using each interval's duration and value span. For custom linking rules
use `editor.editTrack(address, (initial, input) => ...)` directly. Return
one immutable track with the same address for the whole gesture update,
or `initial` for no change. This lets a host handle zero spans or its own
curve types without adopting the built-in normalized linking convention.

## Insert a key without changing motion

Use this for an **Add key** button on a timeline. A key placed on a quadratic
fade at time 0.5 has value 25. At time 0.75 the fade still reaches 56.25.

```ts
import { Property, ValueType } from 'palka/properties'
import { PropertyAddress, Track } from 'palka/animation'
import { KeyframeEditor } from 'palka/keyframes'
import { History } from 'palka/history'

const x = new Property('x', ValueType.number, (node: { x: number }) => node.x)
const address = new PropertyAddress('card', x)
const motion = new Track(address, [
  { time: 0, value: 0, curve: t => t * t },
  { time: 1, value: 100 }
])

const split = motion.insertKey(0.5)
split.keys[1].value  // 25
split.sample(0.75)   // 56.25
motion.keys.length   // 2

const history = new History()
const editor = new KeyframeEditor(history, [motion])
editor.seek(0.5)
editor.insertKey(address) // true
editor.insertKey(address) // false, already keyed
history.undo()            // restores motion
history.redo()            // restores the three-key track
```

- `Track.insertKey(time)` samples the raw track before expressions and
  normalization. It returns the same track at an existing key. Insertion
  outside the range extends the constant endpoint with Hold.
- `KeyframeEditor.insertKey(address)` uses the playhead, emits one `change`
  and records one history command. It returns false for a missing track,
  an existing key or an active gesture. This keeps inherited channels free
  of accidental overrides. Check application permissions before calling it.
- Numeric Bézier intervals get new local handles via de Casteljau subdivision.
  `Curve.split(t)` accepts local time strictly between 0 and 1. It returns a
  pair of curves or `null` when independent local curves cannot safely be built.
- For a custom mixer, pass an optional second function to
  `new Interpolator(mix, split)`. The contract is
  `split(from, to, progress) → [left, right] | null`. Progress already
  includes easing. The left rule mixes from the start to the sampled value,
  the right rule from that value to the end. Each receives local progress
  from 0 to 1. Return `null` if these rules cannot reproduce the original.
- Custom timing functions, unsplittable excursions and mixers without a
  usable split retain the original endpoints in `key.domain`. For spatial
  and custom splitters this also applies if either timing control's Y lies
  outside [0, 1]. Progress could cross back into the other half. Repeated
  insertions reuse the same domain without chaining evaluations.
- Check for `key.domain` before exposing local handles. Replacing a restricted
  interval's mixer explicitly with a different one clears that interval's
  domain and starts local sampling with its existing timing curve.
- When saving, include `domain` if present. Encode `from` and `to` like key
  values, and `start` and `end` like key times. Restore the mixer and timing
  function from application IDs or Bézier controls before constructing the
  track. A domain must cover its outgoing interval.
- Setting an explicit value with `withKey` starts local interpolation on
  affected intervals and clears their retained domains. Even passing a
  sampled value to `withKey` can change the motion inside an interval.

## A custom type and an instance path

```ts
import { Property, ValueType } from 'palka/properties'
import { PropertyAddress, Track, Interpolator } from 'palka/animation'

type Point = Readonly<{ x: number, y: number }>
const point = new ValueType<Point>('point', (a, b) => a.x === b.x && a.y === b.y)
const center = new Property('center', point, (effect: { center: Point }) => effect.center)
const address = new PropertyAddress('photo-7', center, { path: ['effects', 'blur-3'] })
const move = new Interpolator<Point>((a, b, t) => ({
  x: a.x + (b.x - a.x) * t * t,
  y: a.y + (b.y - a.y) * t
}))
const track = new Track(address, [
  { time: 0, value: { x: 0, y: 0 } },
  { time: 2, value: { x: 8, y: 8 } }
], move)
track.sample(1) // { x: 2, y: 4 }
```

## Composing channels

Use a `PropertyChannel` when a part of a value needs its own keys. Define the
projection once per schema and reuse it across frames and objects. The
channel ID is local to the property. A channel address retains the owner's
ID, nested path and property ID. A whole track and its channels can coexist.

### Position with a separate X track

```ts
import { Property, ValueType } from 'palka/properties'
import { EvaluationContext, Interpolator, PropertyAddress, PropertyChannel, Track,
  type Compose } from 'palka/animation'

type Point = { x: number, y: number }
const number = new ValueType<number>('number')
const position = new Property('position', new ValueType<Point>('point'),
  (card: { position: Point }) => card.position)
const whole = new PropertyAddress('card-7', position)
const x = new PropertyChannel('x', number, (p: Point) => p.x)
const y = new PropertyChannel('y', number, (p: Point) => p.y)
const point: Compose<Point> = (_, read) => ({ x: read(x), y: read(y) })

const motion = new Track(whole, [
  { time: 0, value: { x: 10, y: 20 } },
  { time: 2, value: { x: 30, y: 80 } }
], new Interpolator<Point>((a, b, t) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t * t
})))
const horizontal = new Track(x.address(whole), [
  { time: 0, value: -5 }, { time: 2, value: 5 }
], Interpolator.linear)

const card = { position: { x: 2, y: 3 } }
const frame = new EvaluationContext(1, [horizontal, motion])
frame.read(whole, card)                // { x: 20, y: 35 }
frame.read(y.address(whole), card)     // 35
frame.compose(whole, card, point)      // { x: 0, y: 35 }
frame.at(2).compose(whole, card, point) // { x: 5, y: 80 }
```

Use `base(whole, target)` to inspect the original track, and `compose` for
the displayed result. With no whole track, the model supplies the starting
value. Each channel uses its own track if present, including zero and false.
Otherwise its getter receives the sampled whole value. Removing the X track
reveals the original X curve. Even a single key masks that channel at every
time because tracks hold their endpoints.

### Fade a color without replacing RGB

```ts
import { Color } from 'palka/color'
import { Property, ValueType } from 'palka/properties'
import { EvaluationContext, Interpolator, PropertyAddress, PropertyChannel, Track,
  type Compose } from 'palka/animation'

const color = new Property('fill', new ValueType<Color>('color'),
  (shape: { fill: Color }) => shape.fill)
const fill = new PropertyAddress('shape-3', color)
const alpha = new PropertyChannel('alpha', new ValueType<number>('number'),
  (value: Color) => value.alpha)
const fade = new Track(alpha.address(fill), [
  { time: 0, value: 0 }, { time: 2, value: 1 }
], Interpolator.linear)
const rgba: Compose<Color> = (base, read) => base.opacify(read(alpha))
const shape = { fill: new Color(10, 20, 30, 0.8) }
const sample = new EvaluationContext(1, [fade])
sample.compose(fill, shape, rgba) // Color(10, 20, 30, 0.5)
shape.fill.alpha                  // 0.8
```

For linked paint, resolve the swatch in the property getter. Compose a fresh
color for the instance. Put a track on the swatch itself only if every linked
instance should change.

### Rules for readers and editors

- Keep the assembler pure. Read independent components from the same raw value
  and build one result. Preserve all unmodified components. Choose units,
  constraints and color spaces in the application. Unknown channels remain
  in the track set and have no effect unless the assembler requests them.
- EvaluationContext indexes active channel groups once. Frames from `at` reuse
  that index. Without channel sources or expressions, `compose` returns the
  whole value without calling the assembler. Samples are cached per frame.
  Composed values are assembled on demand, so a live base property stays live.
- Use `editor.compose(whole, card, point)` during a gesture. To key X, bind
  `x.address(whole).property` and return the corresponding channel address for
  each target. The first relative edit starts at the animated X. Preview and
  undo preserve the whole track. Writing a key to the whole track alone
  cannot change an X that already has an override.
- Use the same ValueType instances for all matching descriptors. Channel IDs
  must be unique within a property. A channel cannot itself own channels.
  Use the owner's path to distinguish nested instances.

## Custom sources and frame inputs

A `Source<T, V, E>` pairs a property address with a synchronous sampler.
`T` is the target type, `V` the result, and `E` the environment your sampler
needs. A track already satisfies this interface and still supports
`track.sample(time)` on its own.

Continue the fade example above. Drive visibility from the animated opacity
and a threshold supplied by the view. Replace the old visibility track so each
address has exactly one source.

```ts
import type { Source } from 'palka/animation'

type Environment = { readonly threshold: number }

const gate: Source<typeof picture, boolean, Environment> = {
  address: shown,
  sample(time, frame) {
    return time >= 0 && frame.read(alpha, picture) >= frame.environment.threshold
  }
}

const view = new EvaluationContext(0.5, [fade, gate], {
  environment: { threshold: 0.4 }
})
view.read(shown, picture)                 // false (opacity 0.25)
view.at(1).read(shown, picture)           // true  (opacity 0.5)
view.at(1, { threshold: 0.6 }).read(shown, picture) // false
```

- Supply a fresh immutable snapshot when inputs change. The context borrows
  the environment by reference. `at(time)` shares it and the source index,
  while `at(time, nextEnvironment)` replaces the inputs for the new frame.
  Both start with an empty sample cache, even at the same time.
- Inside `sample`, the read-only `EvaluationFrame<E>` exposes `time`,
  `environment`, `read`, `compose` and `at(time)`. Read another address to
  depend on its value. Use `frame.at(time - delay)` for a recorded signal at
  an earlier time. A live pointer snapshot stays the same across those times.
- Keep sampling pure. Each successful sample is cached per address per frame.
  A dependency cycle within a frame throws. Use a stopping condition for recursive time offsets.
  See [dependency rules](#dependencies-and-caching).
- Omit the options for tracks and sources that need no inputs. The default
  environment is `undefined`. Use a property and a track for inputs that
  users should animate. Only tracks go into `KeyframeEditor`.

## Expressions and base values

A source supplies a value. An `Expression` transforms that value for one address.
You can add or remove a formula without rewriting keys. With no source the
formula receives the model value, or the inherited component for a channel.

Continue [Position with a separate X track](#position-with-a-separate-x-track).
Double the position, then offset X by a quarter of the evaluated Y coordinate.

```ts
import { Expression } from 'palka/animation'

const part = x.address(whole)
const double = new Expression(whole, p => ({ x: 2 * p.x, y: 2 * p.y }))
const offset = new Expression(part, (value, ctx) =>
  value + ctx.read(y.address(whole), card) / 4
)
const options = { expressions: [double, offset] }
const projected = new EvaluationContext(1, [motion, horizontal], options)

projected.base(whole, card)            // { x: 20, y: 35 }
projected.read(whole, card)            // { x: 40, y: 70 }
projected.base(part, card)             // 0 from the independent X track
projected.compose(whole, card, point)  // { x: 17.5, y: 70 }

const inherited = new EvaluationContext(1, [motion], options)
inherited.base(part, card)             // 40 from the evaluated parent
inherited.compose(whole, card, point)  // { x: 57.5, y: 70 }
```

| Call | Result |
| --- | --- |
| `base(address, target)` | Input before this address’s formula and output constraint. |
| `read(address, target)` | Normalized result after this address’s formula, before channel assembly. |
| `compose(whole, target, assemble)` | Whole value normalized after assembling active channels. |

For a typed environment, declare `new Expression<Target, Value, Environment>(address, evaluate)`.
Use synchronous, trusted functions and return a fresh value when changing objects.
The callback receives a value and an evaluation frame. It never needs to mutate the
model. Store application-defined formula IDs and parameters in documents.

### Normalization order

Keep fractional samples through the formula. For a copies track from 1 to 4
at time 0.2, doubling 1.6 first gives 3.2 and rounds to 3. Rounding before
doubling would incorrectly produce 4.

```ts
import { Property, ValueType } from 'palka/properties'
import { numberConstraint } from 'palka/number'
import { PropertyAddress, Track, Expression, EvaluationContext } from 'palka/animation'

const copies = new Property('copies', ValueType.number,
  (item: { copies: number }) => item.copies,
  { normalize: numberConstraint({ min: 1, round: 'nearest' }) })
const at = new PropertyAddress('shape', copies)
const track = new Track(at, [{ time: 0, value: 1 }, { time: 1, value: 4 }])
const frame = new EvaluationContext(0.2, [track], {
  expressions: [new Expression(at, value => value * 2)]
})
const item = { copies: 1 }
frame.base(at, item) // 1.6
frame.read(at, item) // 3
```

- A channel without its own source inherits the parent after the parent
  formula and before the parent constraint. A channel formula then receives
  the inherited component or its own sample at full precision.
- Use `new PropertyChannel('x', ValueType.number, (p: Point) => p.x, { normalize: Math.round })`
  to round X after its formula. Direct channel reads and active channel
  overrides in `compose` apply this rule. Untouched components pass through.
- The assembler receives the unrounded whole. Its result goes through the
  whole property's rule once. With no active channels the assembler is skipped
  and the whole rule still runs. Put invariants that must always hold on the
  whole property, including constraints across components.
- [Output rules](properties.md#output-constraints-and-rounding) also apply to
  untracked model values. The model remains unchanged. Expressions can use
  `ctx.read` for a constrained dependency or `ctx.base` for its original input.

### Dependencies and caching

- Register at most one source and one expression per address. The order of
  registration does not matter. Use `ctx.read(other, target)` for dependencies.
- For the current property use the callback's first argument or `ctx.base`.
  Reading your own result through `ctx.read` creates a cycle. A channel can
  read its parent with `ctx.read`, but composing the parent may request the
  same channel again.
- Successful samples and formula results are cached separately per frame.
  A shared dependency runs once. Failed evaluations can be retried. Direct
  model reads and the assembler remain live. Start a fresh frame after edits.
- Cycles within one frame throw a circular evaluation error. A chain through
  `ctx.at(time)` can visit fresh frames indefinitely. A guard limits synchronous
  nesting to 256 active source and expression calls across related frames.
  This limit does not restrict the number of independent properties in a frame.

## Identity and lifetime

- Scope one index to one document. Use persistent owner and path IDs. A path
  distinguishes instances of a repeated property. An optional `channel` is part
  of identity. Provide a scalar descriptor for a scalar channel. Your editor
  decides how to combine a whole value and channels.
- The application resolves the target. Pass the object expected by the descriptor
  to `read`. A rebuilt descriptor with the same property ID must reuse the same
  `ValueType` instance. An incompatible type throws even on a cache hit.
- Create a context for a source set. Call `at(time)` for each additional frame.
  This shares the index. Each frame caches only its own animated samples.
  Rebuild the index when sources or expressions change. Model reads are live, so keep the model
  stable during evaluation. Frames do not snapshot the document.
- The key list and key records are frozen. Object values are borrowed. Use immutable
  values and pure interpolators. A recursive sample of the same address throws.
  Use your editor's history for edits and replace tracks on commit.
- Persist IDs, values, times and application-defined interpolation names. Resolve
  them through trusted code on load. The runtime address contains a descriptor,
  and its lookup key is internal to the index. The module does not define a file format.

## Editing keyframes

Load the optional `palka/keyframes` entry for key editing. Its browser imports
are `palka/animation`, `palka/properties` and `palka/events`. The example also
uses `palka/history` and `palka/interaction`. Playback can use the animation
entry alone.

Use one editor per document or composition. Supply the same history instance
as other edits. Choose this binding explicitly when a field is in key mode.
Keep the regular binding for base edits.

```ts
import { Property, ValueType } from 'palka/properties'
import { Interpolator, PropertyAddress, Track } from 'palka/animation'
import { KeyframeEditor } from 'palka/keyframes'
import { InteractionController } from 'palka/interaction'
import { History } from 'palka/history'

type Item = { id: string, x: number, locked?: boolean }
const x = new Property('x', new ValueType<number>('number'), (item: Item) => item.x)
const address = (item: Item) => new PropertyAddress(item.id, x)
const a = { id: 'a', x: 1 }
const b = { id: 'b', x: 2 }
const selection: Item[] = [a, b]
const slide = new Track(address(a), [
  { time: 0, value: 10 },
  { time: 2, value: 30 }
], Interpolator.linear)

const history = new History()
const editor = new KeyframeEditor(history, [slide])
editor.seek(1)
const field = editor.bind(x, () => selection, {
  address,
  canEdit: item => !item.locked,
  interpolator: Interpolator.linear,
  apply: (initial, delta: number) => initial + delta
})

const gesture = new InteractionController<number>()
const edit = field.createEdit()
if (edit) {
  gesture.begin(edit)
  gesture.update(3)
  gesture.update(5)
  editor.read(address(a), a) // 25
  editor.read(address(b), b) // 7
  gesture.commit()
}
history.undo() // 20 and 2 at time 1
history.redo() // 25 and 7 again
// a.x and b.x still hold 1 and 2
```

- `bind` returns a PropertyBinding. Its reading follows the current selection
  and includes the preview. Create the edit on first input. It captures the
  selected targets, time, addresses and initial values. Send the full change
  since the start of the gesture on every update. Keep `apply` pure. To set
  absolute values use `apply: (_, value: number) => value`.
- On Escape or panel disposal call `gesture.cancel()`. Cancel before rebinding a
  control or scrubbing. A time change also invalidates the draft, so a late
  commit cannot move keys to a different time. Callers still own the controller.
- A locked target makes the whole selection unavailable. Check membership and
  edit permissions in `canEdit`. If targets share an address, they must agree on
  the new value. The editor publishes each preview only after all inputs succeed.
- Use `editor.read(address, target)` for the editable key value and
  [`editor.frame(options)`](#preview-with-expressions) for evaluated output. Listen to
  `preview` for updates and cancellation, `time` for seeking and `change` for
  committed edits, undo and redo. Only `change` represents a document mutation.
  Rebuild export contexts from `editor.tracks` on change. Earlier contexts keep
  their own immutable tracks.
- Committing compares each result with its starting value via ValueType.equals.
  Unchanged values create no key. For a timeline insertion without a value
  edit, use [editor.insertKey](#insert-a-key-without-changing-motion).
  Editing an exact key replaces its value. Track.withKey preserves the outgoing
  interval rule when splitting an interval. Custom easing starts again on each
  side of the split.
- In key mode an untracked target starts at its base value. Its first changed
  value creates a single-key track, which holds that value for **all** times.
  Include an earlier key if you want a transition. Undo removes the new track.
  Saving tracks and choosing how to address document objects remain application tasks.

## Preview with expressions

Continue [Editing keyframes](#editing-keyframes) after redo. The key for A
now holds 25. Apply a gain of two while editing it. B follows the evaluated
value of A. Both formulas use the same frame and see all changes together.

```ts
import { Expression } from 'palka/animation'

const gain = new Expression<Item, number, { gain: number }>(
  address(a), (value, ctx) => value * ctx.environment.gain
)
const follow = new Expression(address(b), (_, ctx) => ctx.read(address(a), a) + 1)
const options = { expressions: [gain, follow], environment: { gain: 2 } }
const render = () => editor.frame(options)
const drag = () => editor.edit<number>(add => {
  add(address(a), a, (initial, delta) => initial + delta)
})

const first = drag()
if (first) {
  gesture.begin(first)
  gesture.update(5)
  const preview = render()
  preview.base(address(a), a) // 30
  preview.read(address(a), a) // 60
  preview.read(address(b), b) // 61
  gesture.cancel()
  render().read(address(a), a) // 50
  preview.read(address(a), a)  // still 60
}

const second = drag()
if (second) {
  gesture.begin(second)
  gesture.update(5)
  gesture.commit()
  editor.track(address(a))?.sample(1) // 30
  render().read(address(b), b)        // 61
  history.undo()
  render().read(address(b), b)        // 51
  history.redo()
  render().read(address(b), b)        // 61
}
```

- Capture one frame per redraw after `preview`, `change` or `time`. Share it
  between renderers and dependent properties. Each call to `frame` starts
  a fresh cache. Reuse an array of expressions, since a generator can run out.
- `editor.read` and bindings expose editable inputs. `editor.compose` applies
  output constraints without formulas. Use `editor.frame(options)` to include formulas.
  A frame's `base` skips the address's formula and normalization. For an inherited
  channel its parent may already have a formula. When adding the first channel
  key, choose the desired input explicitly if it differs from the raw component.
- Preview changes shadow committed tracks in a sparse `SourceIndex`. A read
  at the edit time uses the draft directly. A delayed formula calling `at`
  samples the curve the edit would commit, including newly created tracks.
  Earlier frames retain their own preview even after cancel or undo.
- History stores the raw keys. Supply expressions and the environment again
  when rendering. For export during a gesture use
  `new EvaluationContext(time, editor.tracks, options)` to omit the draft.
  As with any context, keep the target model and environment stable while reading.

## One gesture for several tracks

Use `editor.bind` for one property across a selection. Use `editor.edit<Input>`
when a gesture needs several value types or different operations per address.
Each call to `add(address, target, apply, rules?)` infers the target and return
type from that address. All writes receive the same input.

Here a point track controls the path and an existing scalar track overrides X.
The drag changes the visible X through its own track and the Y through the
point track. Writing only the point would leave the visible X unchanged.

```ts
import { Property, ValueType } from 'palka/properties'
import { Interpolator, PropertyAddress, PropertyChannel, Track,
  type Compose } from 'palka/animation'
import { KeyframeEditor } from 'palka/keyframes'
import { InteractionController } from 'palka/interaction'
import { History } from 'palka/history'

type Point = { x: number, y: number }
const point = new ValueType<Point>('point', (a, b) => a.x === b.x && a.y === b.y)
const position = new Property('position', point, (card: { position: Point }) => card.position)
const whole = new PropertyAddress('card', position)
const x = new PropertyChannel('x', new ValueType<number>('number'), (p: Point) => p.x)
const part = x.address(whole)
const card = { position: { x: 2, y: 3 } }
const motion = new Track(whole, [
  { time: 0, value: { x: 10, y: 20 } },
  { time: 2, value: { x: 30, y: 50 } }
], new Interpolator<Point>((a, b, t) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t
})))
const horizontal = new Track(part, [
  { time: 0, value: -10 }, { time: 2, value: 10 }
], Interpolator.linear)

const history = new History()
const editor = new KeyframeEditor(history, [motion, horizontal])
editor.seek(1)
const assemble: Compose<Point> = (base, read) => ({ x: read(x), y: base.y })
const visible = () => editor.compose(whole, card, assemble)
const gesture = new InteractionController<Point>()
const move = editor.edit<Point>(add => {
  add(whole, card, (start, delta) => ({ x: start.x, y: start.y + delta.y }))
  add(part, card, (start, delta) => start + delta.x)
})
if (move) {
  gesture.begin(move)
  gesture.update({ x: 10, y: 10 })
  gesture.update({ x: 90, y: 65 })
  visible()                // { x: 90, y: 100 }
  editor.read(whole, card) // { x: 20, y: 100 }
  gesture.commit()
  history.undo()           // both tracks restored, visible position (0, 35)
  history.redo()           // visible position (90, 100)
}
```

- Declare writes synchronously at gesture start. Return early if `edit` returns
  null for an empty plan, locked target or another active gesture. Each write
  accepts optional `canEdit` and `interpolator` rules as in a field binding.
  Check target membership in `canEdit` if an object can disappear mid-drag.
- Every update uses values from the original time. Each handler receives
  `(initial, input, target)`. Keep it pure. Send absolute displacement from the
  press. The editor publishes one preview after all handlers succeed.
- Call `gesture.cancel()` on Escape. Seeking, losing permission on one target
  or a failed update through InteractionController discards the entire draft.
  Duplicate writes must agree on type and value. Commit replaces all changed
  tracks in one history command. Unchanged tracks retain their original curves.
- With reference equality, return the original object for an unchanged point.
  Alternatively use a structural comparator as above. An X-only movement
  should never split the point curve unnecessarily.
- Your tool chooses the destination tracks. If X has no separate track and the
  intention is to keep both coordinates together, add just the whole position
  and update both components. Creating the first X key explicitly takes over
  that channel for all times.
