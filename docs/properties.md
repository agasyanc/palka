# Properties

[Palka](../README.md) · [Inspector](inspector.md) · [Editing](editing.md)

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
