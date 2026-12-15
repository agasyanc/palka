# Property inspector

Use an inspector to project editor state into independent sections. It needs no
DOM, CSS or rendering backend. A React or Vue adapter can publish the active IDs
to its store. A Stimulus controller can keep one instance per connection.

## A timeline in plain JavaScript

Install with `npm install @agasyanc/palka`. With a browser import map, map
`palka/inspector` to `./dist/inspector.js` and use that name in the import.

```js
import { Inspector } from '@agasyanc/palka/inspector'

const state = { clip: null, frame: 0 }
const inspector = new Inspector(() => ({ ...state }), {
  frames: null, // deterministic manual frames for this example
  onChange: ids => console.log('Visible sections', ids)
})
const remove = inspector.register('timing', {
  matches: ({ clip }) => clip !== null,
  bind({ clip }, previous) {
    if (previous && previous.clip !== clip) console.log('Leaving', previous.clip.name)
  },
  update({ clip, frame }) { console.log(clip.name, frame - clip.start) },
  unbind({ clip }) { console.log('Released', clip.name) }
})

state.clip = { name: 'Intro', start: 5 }
inspector.refresh()
inspector.flush() // Intro -5
state.frame = 10
inspector.update()
inspector.flush() // Intro 5
remove()
inspector.flush()
inspector.destroy()
```

## Choosing a lifecycle

- Omit `frames` for browser animation frames or pass your own FrameSource.
  Registration and removal request a refresh. IDs are unique. Call the returned
  disposer to unregister a plugin. Its binding ends at the next refresh.
- Use `refresh()` when selection, permissions, order or applicability may change.
  It runs matches, releases departing sections, then binds and updates each
  current section. Optional `rank(id, context)` sorts lower ranks first, with
  registration order for ties. Project `activeIds` in that order for keyboard access.
- Use `update()` for playhead movement or previews on the same targets. It skips
  matching and binding. A refresh wins when both are requested. Each pass reads
  one fresh context. Keep stable target identities in it. The inspector retains
  the last context by reference and does not clone your document.
- `flush()` handles pending work now. New requests during a pass wait for the next
  frame. `suspend()` cancels work and releases active sections. `resume()` requests
  a fresh binding. `destroy()` releases bindings and stops scheduling permanently.
- Keep fields mounted while editing. Compare target identity in bind before
  replacing a draft. Commit or cancel previews in the application, including on
  unbind. Disconnect application event subscriptions when the host unmounts.
