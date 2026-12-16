import { mountEditor } from './layers/editor.js'
import { mountBoard } from './shared.js'
import { mountShapes } from './shapes.js'
import { mountHistory } from './history.js'
import { mountMenus } from './menus.js'
import { mountPopover } from './popover.js'

const examples = {
  menus: {
    mount: mountMenus, source: 'menus.js', guide: 'ui.md#command-menus',
    intro: 'Open Shape or right-click the preview. Use ↑ and ↓ to browse, → to enter Fill and Escape to go back.'
  },
  popover: {
    mount: mountPopover, source: 'popover.js', guide: 'ui.md#popover',
    intro: 'Use the Grid button or right-click near a corner. Try Tab, Enter and Escape. The same panel fits both anchors.'
  },
  layers: {
    mount: mountEditor, source: 'layers/editor.js', guide: 'first-editor.md',
    intro: 'Move a card and open its note. Two canvases, an SVG connector and a native HTML field follow the same camera.'
  },
  shapes: {
    mount: mountShapes, source: 'shapes.js', guide: 'editing.md#shape-tool',
    intro: 'Drag to draw. Hold Shift for equal sides or Alt to draw from the center. Escape cancels. Switch storage and try the slider.'
  },
  history: {
    mount: mountHistory, source: 'history.js', guide: 'editing.md#history',
    intro: 'Drag the slider to change the corners. A whole drag becomes one undo step. Press Escape during a drag to cancel.'
  },
  board: {
    mount: mountBoard, source: 'shared.js', guide: 'extensions.md#shared-documents',
    intro: 'Two local copies, no server. Move the stroke on both sides, sync, then undo one move and sync again.'
  }
}

const root = document.querySelector('#example')
const repo = 'https://github.com/agasyanc/palka/blob/main/'
let dispose
function show() {
  dispose?.()
  root.replaceChildren()
  const hash = location.hash.slice(1)
  const name = Object.hasOwn(examples, hash) ? hash : 'layers'
  const example = examples[name]
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + name) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  document.querySelector('#intro').textContent = example.intro
  document.querySelector('#source').href = repo + 'examples/' + example.source
  document.querySelector('#guide').href = repo + 'docs/' + example.guide
  dispose = example.mount(root)
}
window.addEventListener('hashchange', show)
document.querySelector('#restart').onclick = show
show()
