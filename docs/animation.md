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
