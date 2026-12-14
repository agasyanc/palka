# Native editor controls

The optional `palka/ui` module works independently of the scene, tools and camera.
These additions are on the development branch after 1.1.0. Use a build from this branch
until the next release. For the scoped npm package replace `palka/` with `@agasyanc/palka/`.

## Create and mount

```js
import { Button, Toggle, Checkbox } from 'palka/ui'

const bar = document.querySelector('#controls')
const save = new Button({ label: 'Save', onClick: () => editor.save() })
const grid = new Toggle({
  label: 'Grid',
  pressed: editor.grid,
  onChange: visible => editor.setGrid(visible)
})
const snap = new Checkbox({
  label: 'Snap to points',
  checked: editor.snap,
  onChange: checked => editor.setSnap(checked)
})
bar.append(save.element, grid.element, snap.root)
```

New buttons use `type="button"`. Enter and Space activate buttons. Space toggles a focused
checkbox. Use the same name for both toggle states. Set `snap.indeterminate = true` to
display a mixed selection. The browser clears it on a user click. Setting `checked`,
`pressed`, `indeterminate` or `disabled` in code never calls the callbacks.

When selection depends on another object, pass `controlled: true` to Toggle.
The callback receives the requested state. Assign `control.pressed` from the actual
model after the request, including changes originating from shortcuts or history.

## Attach to existing markup

```html
<button type="button" id="undo" aria-label="Undo">
  <span aria-hidden="true">↶</span>
</button>
<label><input id="guides" type="checkbox"> Show guides</label>
```

```js
const undo = new Button({ element: document.querySelector('#undo'), onClick: () => editor.undo() })
const guides = new Checkbox({
  element: document.querySelector('#guides'),
  onChange: value => editor.setGuides(value)
})
// In disconnect or effect cleanup
undo.destroy()
guides.destroy()
```

Attach once per mount. Supply an accessible name in markup or pass a label to set
`aria-label`. Attachment preserves children, placement and button type. For attached
checkboxes `root` is the input itself. Use `element` for the native focus target.
`destroy()` releases listeners and is safe to repeat. It leaves the element, CSS classes,
attributes and native browser behavior intact. The host owns removal and external subscriptions.

## Optional styling

Load `dist/ui.css` with a stylesheet link or import `palka/ui.css` in a CSS build.
There is no global reset or runtime style injection. For Tailwind v4 declare the
layer order before imports so utilities can override the default appearance.

```css
@layer theme, base, palka, components, utilities;
@import "tailwindcss";
@import "palka/ui.css";

.inspector {
  --palka-control-height: 28px;
  --palka-gap: 4px;
  --palka-padding: 6px;
  --palka-radius: 4px;
  --palka-focus: #164acb;
}
```

Set `color-scheme: light dark` on a host to follow system colors. Custom themes can
override `--palka-surface`, `--palka-text`, `--palka-border`, `--palka-accent` and
`--palka-on-accent`. Check contrast and focus against the actual host background.
Use Tab, Shift+Tab, Enter and Space in the integrated editor. Verify that shortcuts
leave these keys to focused controls. Run `npm run build && npm run test:ui` with
Chrome installed for the keyboard and axe checks.
