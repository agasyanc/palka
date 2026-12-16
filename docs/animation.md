# Sampling animated properties

[Palka](../README.md) · [Properties](properties.md) · [Integration](integrations.md)

Read two times from the same model for a thumbnail and a main view. The optional
animation entry has no DOM, renderer, timer or playback loop. A static editor can
keep using just the properties entry.

## Fade a picture and switch visibility

The examples use the short import map names. With the scoped npm package, use
`@agasyanc/palka/properties` and `@agasyanc/palka/animation` once released.

```ts
import { Properties, ValueType } from 'palka/properties'
import { PropertyAddress, Track, Interpolator, EvaluationContext } from 'palka/animation'

const schema = new Properties<{ opacity: number, visible: boolean }>()
const opacity = schema.define('opacity', new ValueType<number>('number'), p => p.opacity)
const visible = schema.define('visible', new ValueType<boolean>('boolean'), p => p.visible)
const picture = { opacity: 0.8, visible: true }

const alpha = new PropertyAddress('photo-7', opacity)
const shown = new PropertyAddress('photo-7', visible)
const fade = new Track(alpha, [
  { time: 0, value: 0 },
  { time: 2, value: 1 }
], Interpolator.linear)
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
times return the key value. Step is the default for any value type. To hold just
one interval in a numeric track, put `interpolator: Interpolator.step<number>()`
on its **starting** key. A single key is constant. Omit a track to read the live
base property. Empty tracks, duplicate times, nonfinite times and duplicate
tracks at one address throw.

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

## Identity and lifetime

- Scope one index to one document. Use persistent owner and path IDs. A path
  distinguishes instances of a repeated property. An optional `channel` is part
  of identity. Provide a scalar descriptor for a scalar channel. Your editor
  decides how to combine a whole value and channels.
- The application resolves the target. Pass the object expected by the descriptor
  to `read`. A rebuilt descriptor with the same property ID must reuse the same
  `ValueType` instance. An incompatible type throws even on a cache hit.
- Create a context for a track set. Call `at(time)` for each additional frame.
  This shares the index. Each frame caches only its own animated samples.
  Rebuild the index when tracks change. Base reads are live, so keep the model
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
const selection = [a, b]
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
- Use `editor.read(address, target)` to draw the current preview. Listen to
  `preview` for updates and cancellation, `time` for seeking and `change` for
  committed edits, undo and redo. Only `change` represents a document mutation.
  Rebuild export contexts from `editor.tracks` on change. Earlier contexts keep
  their own immutable tracks.
- Committing compares each result with its starting value via ValueType.equals.
  Unchanged values create no key. Editing an interpolated value inserts a key.
  Editing an exact key replaces its value. Track.withKey preserves the outgoing
  interval rule when splitting an interval. Custom easing starts again on each
  side of the split.
- In key mode an untracked target starts at its base value. Its first changed
  value creates a single-key track, which holds that value for **all** times.
  Include an earlier key if you want a transition. Undo removes the new track.
  Saving tracks and choosing how to address document objects remain application tasks.
