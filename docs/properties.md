# Properties

[Palka](../README.md) · [Animation](animation.md) · [Inspector](inspector.md) · [Editing](editing.md)

Create a schema once and share it across objects. This entry has no browser dependencies.

```ts
import { Properties, ValueType } from 'palka/properties'

type Picture = { opacity: number, visible: boolean }
const pictures = new Properties<Picture>()
const number = new ValueType<number>('number')
const opacity = pictures.define('opacity', number, picture => picture.opacity)
pictures.define('visible', new ValueType<boolean>('boolean'), picture => picture.visible)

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
