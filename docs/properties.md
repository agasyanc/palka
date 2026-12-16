# Properties

[Palka](../README.md) · [Animation](animation.md) · [Inspector](inspector.md) · [Editing](editing.md)

Create a schema once and share it across objects. This entry has no browser dependencies.

```ts
import { Properties, ValueType } from 'palka/properties'

type Picture = { opacity: number, visible: boolean }
const pictures = new Properties<Picture>()
const number = ValueType.number
const opacity = pictures.define('opacity', number, picture => picture.opacity)
pictures.define('visible', ValueType.boolean, picture => picture.visible)

const photo = { opacity: 0.5, visible: true }
opacity.get(photo) // 0.5
for (const field of pictures) console.log(field.id, field.get(photo))
```

Keep the result of `define` for typed reads. A dynamic lookup such as
`pictures.get(id)` can be missing and returns a descriptor whose getter reads
`unknown`. Use stable IDs within a schema. Duplicate IDs throw.

Use `new Properties(pictures)` to copy the ordered set of descriptors before
adding document-specific fields. Rebuild that schema when the field list changes.
A getter can compute a value or read a nested object. It runs on every read.
Keep changes and undo in your application's commands.

For structured values supply a comparator. The default is `Object.is`.
A single property can also be used independently.

```ts
import { Property } from 'palka/properties'

type Point = { x: number, y: number }
const point = new ValueType<Point>('point', (a, b) => a.x === b.x && a.y === b.y)
const origin = new Property<{ origin: Point }, Point>('origin', point, item => item.origin)
origin.type.equals(origin.get({ origin: { x: 1, y: 2 } }), { x: 1, y: 2 }) // true
```

## Standard types and custom mixing

Use the shared, frozen instances for common fields. All three compare values
with `Object.is`. A [track](animation.md#choosing-an-interpolator) takes its
default mixing rule from the type.

| Type | Default between keys | Typical use |
| --- | --- | --- |
| `ValueType.number` | Linear | Opacity, width, axis coordinates |
| `ValueType.boolean` | Hold | Visibility |
| `ValueType.string` | Hold | Text, asset IDs |

Use `ValueType.number.mix(10, 30, 0.25)` directly to get 15. Mixing needs no
timeline. It preserves fractional results and accepts progress outside 0–1.
Apply rounding and range limits separately when the field requires them.

For a custom type pass an options object with optional `equals` and `mix`.
The original comparator argument still works. Here the getter and mixer
return ordinary point values.

```ts
import { Property, ValueType } from 'palka/properties'

type Vector = { x: number, y: number }
const lerp = ValueType.number.mix
const vector = new ValueType<Vector>('vector', {
  equals: (a, b) => a.x === b.x && a.y === b.y,
  mix: (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) })
})
const position = new Property('position', vector, (node: { position: Vector }) => node.position)
```

Define the type once and reuse it across descriptors for the same address.
Matching IDs alone do not make instances interchangeable. Existing calls like
`new ValueType<number>('number')` keep Hold. To migrate a schema, replace
the type on all matching descriptors and rebuild their addresses and tracks.
Preserve explicit Hold on numeric IDs or frame indices when needed.

## Output constraints and rounding

Pass a pure `normalize(value, target)` function to `Property` or
`Properties.define`. It can depend on the target. For example, each image
can have a different maximum number of copies.

```ts
import { Properties, ValueType } from 'palka/properties'
import { numberConstraint } from 'palka/number'

type Image = { copies: number, limit: number, opacity: number }
const images = new Properties<Image>()
const count = numberConstraint({ min: 1, round: 'nearest' })
const copies = images.define('copies', ValueType.number, image => image.copies, {
  normalize: (value, image) => Math.min(image.limit, count(value))
})
const unit = numberConstraint({ min: 0, max: 1 })
const alpha = images.define('opacity', ValueType.number, image => image.opacity, {
  normalize: unit
})
const image = { copies: 3.6, limit: 3, opacity: 1.4 }
copies.get(image)                         // 3.6
copies.normalize?.(copies.get(image), image) // 3
unit(alpha.get(image))                    // 1
```

[Frame reads](animation.md#normalization-order) apply the rule automatically.
The property getter, bindings and stored keys keep their inputs. For a hard
edit limit, reuse the rule in the edit command, for example
`apply: (_, next: number) => unit(next)` in a key binding. This deliberately
limits the input before any later formula. Keep display precision in the UI.

| Option | Meaning |
| --- | --- |
| `min`, `max` | Inclusive bounds. Omit either for an open end. |
| `round` | `nearest` (ties toward positive infinity), `floor`, `ceil` or `trunc` toward zero. |
| `step` | Positive spacing from zero. Defaults to 1 with rounding. A step alone selects nearest. |

Without `round` or `step`, fractions survive. Rounding happens before clamping,
so a bound can fall between steps. Decimal steps use floating-point arithmetic.
Explicit bounds, step and input must be finite. Reversed bounds, invalid modes,
nonpositive steps and overflow throw `RangeError`. A rule returns a value
without mutating its arguments. Return a fresh object for structural changes.

## Bind a field to a selection

A binding reads the current targets each time. It returns `empty`, `mixed` or
`uniform` with a value, including a possible `null` or `undefined`. Mixed
reads stop at the first difference according to the property's value type.

```ts
import { PropertyBinding } from 'palka/properties'
import { InteractionController } from 'palka/interaction'

const selection = [photo, { opacity: 1, visible: true }]
const field = new PropertyBinding(opacity, () => selection, {
  edit(targets) {
    const start = targets.map(opacity.get)
    return {
      update(change: { factor: number }) {
        targets.forEach((target, i) => {
          target.opacity = Math.max(0, Math.min(1, start[i] * change.factor))
        })
      },
      cancel() { targets.forEach((target, i) => { target.opacity = start[i] }) },
      commit() {} // This small example has no history.
    }
  }
})

const controller = new InteractionController<{ factor: number }>()
const edit = field.createEdit()
if (edit) {
  controller.begin(edit)
  controller.update({ factor: 0.8 })
  controller.update({ factor: 0.5 }) // halves each original opacity
  controller.commit() // use cancel() on Escape
}
```

Omit the third argument for a read-only field. Use `editable()` to enable a
control. `createEdit()` rechecks the optional `canEdit(targets)` predicate and
returns `null` for an empty or unavailable selection. The factory receives a
copy with duplicates removed in first-seen order. Capture any time or history
context there. Changing selection cannot redirect an existing edit. Cancel a
pending edit before rebinding a control or closing its view.

For undo, begin a [transaction](editing.md) in the interaction's `begin` hook,
preview against its initial snapshots, and commit or cancel once per gesture.
Only applications using the controller need to pin `palka/interaction`.
