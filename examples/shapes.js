import { ShapeTool } from 'palka/tools'
import { Rectangle } from 'palka/geometry'
import { EllipseGeometry, RectGeometry } from 'palka/shapes'

// This example keeps plain records, with the top anchor first for the slider.
function contour(r, ellipse) {
  const Geometry = ellipse ? EllipseGeometry : RectGeometry
  const path = new Geometry(r.width, r.height).toPath()
  return Array.from({length:path.size}, (_, i) => {
    const v = path.vertex(ellipse ? (i + path.size - 1) % path.size : i)
    return { x:r.x + v.position.x, y:r.y + v.position.y,
      dx:v.outgoing?.x ?? 0, dy:v.outgoing?.y ?? 0 }
  })
}

function draw({ bounds, nodes, ellipse }) {
  if (!nodes) {
    const { x, y, width, height, center } = bounds
    return ellipse
      ? `<ellipse cx="${center.x}" cy="${center.y}" rx="${width / 2}" ry="${height / 2}"/>`
      : `<rect x="${x}" y="${y}" width="${width}" height="${height}"/>`
  }
  let d = `M${nodes[0].x} ${nodes[0].y}`
  nodes.forEach((p, i) => {
    const q = nodes[(i + 1) % nodes.length]
    d += ellipse
      ? ` C ${p.x+p.dx} ${p.y+p.dy} ${q.x-q.dx} ${q.y-q.dy} ${q.x} ${q.y}`
      : ` L ${q.x} ${q.y}`
  })
  return `<path d="${d} Z"/>` + nodes.map((p, i) =>
    `<circle cx="${p.x}" cy="${p.y}" r="6" fill="${i ? 'white' : '#ffab53'}"/>`).join('')
}

export function mountShapes(host) {
  host.innerHTML = `<section class="demo">
    <div class="actions">
      <label>Shape <select><option>Rectangle</option><option>Ellipse</option></select></label>
      <label>Store as <select><option>Parameters</option><option>Contour</option></select></label>
      <button type="button">Undo</button>
    </div>
    <svg viewBox="0 0 720 320" aria-label="Draw a shape or adjust the example below"
      style="display:block;width:100%;margin:16px 0;touch-action:none;cursor:crosshair;background:#f6f5fc;border-radius:12px"
      fill="#d9d3fc" stroke="#5844bb" stroke-width="2"></svg>
    <label><span></span><input type="range" min="0" max="720"></label>
  </section>`
  const [kind, storage] = host.querySelectorAll('select')
  const svg = host.querySelector('svg')
  const slider = host.querySelector('input')
  const undo = host.querySelector('button')
  const label = host.querySelector('span')
  function create(bounds) {
    const ellipse = kind.selectedIndex === 1
    return storage.selectedIndex ? { ellipse, nodes: contour(bounds, ellipse) } : { ellipse, bounds }
  }
  const tool = new ShapeTool('draw', create)
  const history = []
  let model = create(new Rectangle(220, 70, 280, 180))
  let pointer = null
  let beforeEdit
  function render() {
    const shape = tool.preview ?? model
    svg.innerHTML = draw(shape)
    label.textContent = shape.nodes ? 'Orange anchor · X' : 'Shape width'
    slider.value = shape.nodes ? shape.nodes[0].x : shape.bounds.width
    slider.disabled = pointer !== null
    undo.disabled = !history.length || pointer !== null
  }
  function change(next) {
    history.push(model)
    model = next
    render()
  }
  undo.onclick = () => {
    model = history.pop()
    kind.selectedIndex = Number(model.ellipse)
    storage.selectedIndex = Number(!!model.nodes)
    render()
  }
  kind.onchange = storage.onchange = () => {
    const xs = model.nodes?.map(p => p.x), ys = model.nodes?.map(p => p.y)
    const bounds = model.bounds ?? new Rectangle(Math.min(...xs), Math.min(...ys),
      Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
    change(create(bounds))
  }
  slider.oninput = () => {
    beforeEdit ??= model
    const x = slider.valueAsNumber
    if (model.nodes) model = { ...model, nodes: [{ ...model.nodes[0], x }, ...model.nodes.slice(1)] }
    else {
      const r = model.bounds
      model = { ...model, bounds: new Rectangle(r.center.x - x / 2, r.y, x, r.height) }
    }
    render()
  }
  slider.onchange = () => {
    if (beforeEdit) history.push(beforeEdit)
    beforeEdit = undefined
    render()
  }
  function input(e) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse())
    return { worldX: p.x, worldY: p.y, screenX: e.clientX, screenY: e.clientY }
  }
  svg.onpointerdown = e => {
    if (pointer !== null || e.button !== 0) return
    pointer = e.pointerId
    svg.setPointerCapture(pointer)
    kind.disabled = storage.disabled = true
    tool.setConstraints(e.shiftKey, e.altKey)
    tool.pointerdown(input(e))
    render()
  }
  svg.onpointermove = e => {
    if (pointer !== e.pointerId) return
    tool.setConstraints(e.shiftKey, e.altKey)
    tool.pointerdrag(input(e))
    render()
  }
  function finish(commit) {
    const id = pointer
    pointer = null
    if (svg.hasPointerCapture(id)) svg.releasePointerCapture(id)
    kind.disabled = storage.disabled = false
    if (commit) change(tool.pointerup())
    else { tool.cancel(); render() }
  }
  svg.onpointerup = e => {
    if (pointer !== e.pointerId) return
    tool.pointerdrag(input(e))
    finish(true)
  }
  svg.onpointercancel = svg.onlostpointercapture = e => {
    if (pointer === e.pointerId) finish(false)
  }
  function key(e) {
    if (pointer === null) return
    if (e.key === 'Escape') return finish(false)
    tool.setConstraints(e.shiftKey, e.altKey)
    render()
  }
  window.addEventListener('keydown', key)
  window.addEventListener('keyup', key)
  render()
  return () => {
    if (pointer !== null) finish(false)
    window.removeEventListener('keydown', key)
    window.removeEventListener('keyup', key)
  }
}

