import { CanvasSurface } from 'palka/canvas'
import { CanvasPipeline } from 'palka/canvas-pipeline'
import { DomInput, observeSurface } from 'palka/dom'
import { FrameScheduler } from 'palka/frame'
import { Point } from 'palka/geometry'
import { History, Transaction } from 'palka/history'
import { Renderer, Scene, SceneNode } from 'palka/scene'
import { RenderLayers } from 'palka/rendering'
import { Selection } from 'palka/selection'
import { Viewport } from 'palka/viewport'
import { Card, CardHitTester } from './card.js'

class CardRenderer extends Renderer {
  render({ ctx }, card) {
    ctx.fillStyle = card.color
    ctx.fillRect(...card.bbox.to_xywh)
  }
}

export function mountEditor(host) {
  const panel = document.createElement('section')
  panel.className = 'palka-demo'
  panel.innerHTML = `
    <header>
      <strong>Palka / Layers</strong>
      <button type="button" class="undo">Undo</button>
      <button type="button" class="redo">Redo</button>
      <button type="button" class="zoom">Zoom 2×</button>
      <button type="button" class="reset">Fit</button>
    </header>
    <div class="stage">
      <canvas class="art" tabindex="0" aria-label="Drag a card or move it with arrow keys"></canvas>
      <svg class="link" width="100%" height="100%" aria-hidden="true">
        <g stroke="#24233a" stroke-width="1.5" fill="#fff">
          <line stroke-dasharray="5 4" vector-effect="non-scaling-stroke" />
          <circle /><circle />
        </g>
      </svg>
      <canvas class="selection" aria-hidden="true"></canvas>
      <div class="pin">
        <button type="button" class="note" aria-expanded="false">Note</button>
        <input hidden aria-label="Note draft" value="Try moving the violet card">
      </div>
    </div>
    <footer>Drag a card · Escape cancels · Click the note to expand it</footer>`
  host.append(panel)
  const get = name => panel.querySelector('.' + name)
  const art = new CanvasSurface(get('art').getContext('2d'))
  const overlay = new CanvasSurface(get('selection').getContext('2d'))
  const note = get('note')
  const view = new Viewport()
  const scene = new Scene(new SceneNode('root'))
  const selected = new Selection()
  const history = new History()
  const transaction = new Transaction()
  const pipeline = new CanvasPipeline()
  pipeline.registerDefault(Card, new CardRenderer())
  scene.hitTesters.register(Card, new CardHitTester())

  const first = new Card('violet', 0, 0, '#6751da')
  const second = new Card('coral', 88, 52, '#ee684d')
  scene.add(first)
  scene.add(second)
  selected.select(first)

  const layers = new RenderLayers()
  const frames = new FrameScheduler(() => layers.render(view.renderView()))
  const link = get('link').querySelector('g')
  const [line, start, end] = link.children
  const pin = get('pin')

  layers.add({
    render(view) {
      scene.root.updateWorldMatrix()
      pipeline.render({ ctx: art.beginFrame(view.matrix), view }, scene.root)
    }
  })
  layers.add({
    render({ matrix, zoom }) {
      const { a, b, c, d, tx, ty } = matrix
      link.setAttribute('transform', `matrix(${a} ${b} ${c} ${d} ${tx} ${ty})`)
      function anchor(card, dot, index) {
        const { x, y } = card.world_bbox.center
        line.setAttribute('x' + index, x)
        line.setAttribute('y' + index, y)
        dot.setAttribute('cx', x)
        dot.setAttribute('cy', y)
        dot.setAttribute('r', 4 / zoom)
        dot.setAttribute('stroke-width', 1.5 / zoom)
      }
      anchor(first, start, 1)
      anchor(second, end, 2)
    }
  })
  const outline = {
    render({ matrix, zoom }) {
      const ctx = overlay.beginFrame(matrix)
      const box = selected.world_bbox
      if (!box) return
      ctx.lineWidth = 2 / zoom
      ctx.strokeStyle = '#24233a'
      ctx.strokeRect(...box.expanded(4 / zoom).to_xywh)
    }
  }
  layers.add(outline)
  layers.add({
    render({ matrix }) {
      const { x, y } = matrix.transformPoint(first.local_to_world(new Point(12, 0)))
      pin.style.transform = `translate(${x}px, ${y - 20}px)`
    }
  })

  function invalidateScene() {
    layers.invalidate()
    frames.request()
  }
  const stopScene = scene.watch('update', invalidateScene)
  const stopView = view.watch('change', invalidateScene)
  const stopSelection = selected.watch('change', () => {
    layers.invalidate(outline)
    frames.request()
  })

  function fit() {
    scene.root.updateWorldMatrix()
    const [a, b] = scene.root.children
    view.fit(a.world_bbox.expand(b.world_bbox), { padding: 44, maxZoom: 1.5 })
  }
  let initialized = false
  const stopSize = observeSurface(get('stage'), size => {
    art.resize(size)
    overlay.resize(size)
    view.resize(size.width, size.height)
    if (!initialized && size.width && size.height) {
      initialized = true
      fit()
    }
    invalidateScene() // The buffer density can change without a logical resize.
  })

  let drag = null
  function buttons() {
    get('undo').disabled = !!drag || !history.canUndo
    get('redo').disabled = !!drag || !history.canRedo
    get('zoom').disabled = get('reset').disabled = !!drag
  }
  buttons()
  const input = new DomInput(get('art'), {
    toWorld: (x, y) => view.toWorld(x, y),
    pointerdown({ worldX, worldY }) {
      get('art').focus({ preventScroll: true })
      scene.root.updateWorldMatrix()
      const point = new Point(worldX, worldY)
      const card = scene.findChild(scene.root, node =>
        scene.hitTesters.resolve(node)?.test(point, node) ?? null)
      if (!card) return selected.clear()
      selected.select(card)
      transaction.begin([card])
      drag = { card, last: point }
      buttons()
    },
    pointerdrag({ worldX, worldY }) {
      if (!drag) return
      const next = new Point(worldX, worldY)
      drag.card.translate(next.subtract(drag.last))
      drag.last = next
    },
    pointerup() {
      if (!drag) return
      transaction.commit(history)
      drag = null
      buttons()
    },
    pointercancel() {
      if (drag) transaction.cancel()
      drag = null
      buttons()
    }
  })
  input.attach()
  get('art').onkeydown = event => {
    if (event.key === 'Escape') return input.cancel()
    const card = selected.items[0]
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    if (!card || drag || !Object.hasOwn(arrows, event.key)) return
    event.preventDefault()
    transaction.begin([card])
    card.translate(new Point(...arrows[event.key]))
    transaction.commit(history)
    buttons()
  }
  get('undo').onclick = () => { history.undo(); buttons() }
  get('redo').onclick = () => { history.redo(); buttons() }
  get('reset').onclick = fit
  get('zoom').onclick = () => view.camera.zoomAt(new Point(view.width / 2, view.height / 2), 2)
  note.onclick = () => {
    const open = note.getAttribute('aria-expanded') !== 'true'
    note.setAttribute('aria-expanded', String(open))
    const draft = panel.querySelector('input')
    draft.hidden = !open
    if (open) draft.focus()
  }

  return () => {
    input.dispose()
    stopSize()
    stopSelection()
    stopView()
    stopScene()
    frames.destroy()
    selected.clear()
    scene.dispose()
    view.destroy()
    panel.remove()
  }
}
