import { vertexEdit } from './vertex-edit.js'
import { Path, PenTool, splitSegment } from 'palka/path'
import { Point, snapDirection } from 'palka/geometry'
import { cubicPoint, newtonNearestT } from 'palka/bezier'
import { MoveTool } from 'palka/tools'
import { TranslateInteraction } from 'palka/transform'
import { MarqueeInteraction } from 'palka/selection'
import { AutoPanController } from 'palka/camera'
import { History } from 'palka/history'

const point = (x, y) => new Point(x, y)
const clamp = p => point(Math.max(12, Math.min(708, p.x)), Math.max(12, Math.min(318, p.y)))
const update = (id, fields) => ({ kind: 'update', id, fields })
const close = closed => ({ kind: 'close', closed })
const sides = ['incoming', 'outgoing']
const position = (v, part) => part === 'anchor' ? v.position : v.position.add(v[part])

// UI selection stays outside the contour. Commands keep only the affected vertices.
export function createPathEditor() {
  let path = new Path({ vertices: [
    { id: 'a', position: point(72, 254), incoming: null, outgoing: point(48, -12), mode: 'free' },
    { id: 'b', position: point(234, 93), incoming: point(-98, 0), outgoing: point(96, 0), mode: 'aligned' },
    { id: 'c', position: point(450, 221), incoming: point(-92, 0), outgoing: point(95, 0), mode: 'aligned' },
    { id: 'd', position: point(648, 64), incoming: point(-78, 16), outgoing: null, mode: 'free' }
  ] })
  const history = new History()
  const drag = new MoveTool()
  let sequence = 0

  const paths = [path]
  const pen = new PenTool()
  let draft, fresh = false, drawing = false

  function command(forward, backward) {
    const target = path
    return {
      execute() { target.apply(forward); path = target },
      undo() { target.apply(backward); path = target }
    }
  }

  function split(i, t) {
    const a = path.vertex(i), b = path.vertex((i + 1) % path.size)
    const id = 'split-' + ++sequence
    const plan = splitSegment(path, i, t, id)
    const inverse = [{ kind: 'remove', id }]
    if (plan.length === 3) {
      inverse.push(update(a.id, { outgoing: a.outgoing }), update(b.id, { incoming: b.incoming }))
    }
    history.execute(command(plan, inverse))
    return id
  }

  function begin(id, part, press, group = []) {
    drag.pointerdown(press, { create: () => translation(id, part, press, group) })
  }

  function translation(id, part, press, group) {
    const v = path.vertex(path.indexOf(id))
    const start = position(v, part)
    const anchors = part === 'anchor'
    const targets = [v]
    if (anchors) {
      for (const other of new Set(group)) {
        if (other !== id) targets.push(path.vertex(path.indexOf(other)))
      }
    }
    const edit = vertexEdit(targets,part,changes => path.apply(changes),
      (changes,original) => history.record(command(changes,original)))
    // Limit a group by a single factor to preserve both direction and spacing.
    const bounds = { left:start.x, right:start.x, top:start.y, bottom:start.y }
    if (anchors) for (const {position:p} of targets) {
      bounds.left = Math.min(bounds.left,p.x)
      bounds.right = Math.max(bounds.right,p.x)
      bounds.top = Math.min(bounds.top,p.y)
      bounds.bottom = Math.max(bounds.bottom,p.y)
    }
    return new TranslateInteraction({
      ...edit,
      start: press?.local ?? start,
      threshold: press ? 3 : 0,
      screenDistance: press ? (_, input) => press.screen.distance(input.screen) : undefined,
      constrain(delta, { shift }) {
        if (!anchors) return delta
        const d = shift ? snapDirection(delta, Math.PI / 4) : delta
        const x = d.x < 0 ? 12 - bounds.left : 708 - bounds.right
        const y = d.y < 0 ? 12 - bounds.top : 318 - bounds.bottom
        return d.multiply(Math.max(0, Math.min(1, d.x ? x/d.x : 1, d.y ? y/d.y : 1)))
      },
      apply(delta, input) {
        if (!anchors && !delta.is_zero) delta = clamp(start.add(delta)).subtract(start)
        edit.apply(delta,input)
      }
    })
  }

  function press(screen, position, shift, closing = false) {
    const last = fresh ? null : path.vertex(path.size - 1)
    const target = closing
      ? { kind: 'edit', vertex: path.vertex(0), close: true }
      : { kind: 'insert', id: 'pen-' + ++sequence, after: last?.id ?? null,
          position: pen.place(position, last?.position, shift) }
    const vertex = pen.pointerdown(screen, target)
    // Only the small SVG demo needs a disposable contour for rendering the preview.
    draft = new Path({ vertices: fresh ? [] : Array.from({length:path.size}, (_,i) => path.vertex(i)) })
    draft.apply([closing ? close(true) : { kind:'insert', after:target.after, vertex }])
  }

  function pull(screen, position, modifiers) {
    const v = pen.pointerdrag(screen, position, modifiers)
    if (v) draft.update(v.id, { incoming:v.incoming, outgoing:v.outgoing, mode:v.mode })
  }

  function release(commit) {
    draft = null
    if (!commit) return pen.cancel()
    const plan = pen.pointerup()
    if (!plan.length) return
    if (fresh) {
      const previous = path, next = new Path()
      next.apply(plan)
      history.execute({
        execute() { paths.push(next); path = next },
        undo() { paths.pop(); path = previous }
      })
      fresh = false
    } else if (plan[0].kind === 'close') {
      const {id, incoming, outgoing, mode} = path.vertex(0)
      history.execute(command(plan, [close(false), update(id, { incoming, outgoing, mode })]))
      drawing = false
    } else {
      history.execute(command(plan, [{kind:'remove', id:plan[0].vertex.id}]))
    }
  }

  return { get path() { return draft ?? path }, paths, history, drag, begin, translation, split,
    pen, press, pull, release,
    get drawing() { return drawing },
    get fresh() { return fresh },
    get background() { return fresh ? paths : paths.filter(item => item !== path) },
    select(i) { path = paths[i] },
    start() { drawing = fresh = true },
    finish() { if (pen.active) release(false); drawing = fresh = false },
    toggle() { history.execute(command([close(!path.closed)], [close(path.closed)])) }
  }
}

// Find the parameter on the clicked edge. A straight edge uses linear progress.
function parameter(a, b, p) {
  if (!a.outgoing && !b.incoming) {
    const d = b.position.subtract(a.position)
    return d.dot(d) ? p.subtract(a.position).dot(d) / d.dot(d) : 0
  }
  const curve = { p0: a.position, p1: a.position.add(a.outgoing ?? Point.zero()),
    p2: b.position.add(b.incoming ?? Point.zero()), p3: b.position }
  let t = 0, distance = Infinity
  for (let i = 0; i <= 32; i++) {
    const d = cubicPoint(curve, i / 32).distance(p)
    if (d < distance) { t = i / 32; distance = d }
  }
  for (let i = 0; i < 4; i++) t = newtonNearestT(curve, p, t)
  return t
}

// One visible path plus a wider transparent hit target for each segment.
function svgGeometry(path) {
  let start, last, d
  const lines = []
  function append(command, x, y) {
    d += command
    lines.push('M' + last + command)
    last = [x, y]
  }
  path.writeTo({
    moveTo(x, y) {
      start = last = [x, y]
      d = 'M' + start
    },
    lineTo(x, y) { append('L' + [x, y], x, y) },
    bezierCurveTo(...args) { append('C' + args, args[4], args[5]) },
    closePath() {
      // A straight closing edge is implicit in Z but still needs a hit target.
      if (lines.length < path.size) lines.push('M' + last + 'L' + start)
      d += 'Z'
    }
  })
  return { d, lines }
}

export function mountPaths(host) {
  const editor = createPathEditor()
  const { history, drag, begin, translation, split, toggle, pen } = editor
  let path = editor.path, cursor = point(110, 150)
  host.innerHTML = `<section class="demo path-demo" aria-label="Path editor">
    <div class="actions">
      <button type="button">Undo</button><button type="button">Redo</button>
      <button type="button">Split segment</button><button type="button">Close path</button>
      <button type="button" class="draw">New path</button>
      <button type="button">Zoom in</button>
      <label>Contour <select></select></label>
    </div>
    <svg viewBox="0 0 720 330" tabindex="0" role="group" aria-label="Editable path"
      aria-describedby="path-help"></svg>
    <div class="actions">
      <label>Vertex <select></select></label>
      <label>Point <select><option value="anchor">Anchor</option>
        <option value="incoming">In handle</option><option value="outgoing">Out handle</option></select></label>
      <button type="button">Select all vertices</button>
      <div role="group" aria-label="Move selected point">${['Left','Up','Down','Right'].map((name,i) =>
        `<button type="button" aria-label="Move ${name.toLowerCase()}">${'←↑↓→'[i]}</button>`).join('')}</div>
      <span class="coordinates"></span>
      <output></output>
    </div>
    <p class="pen-help" id="pen-help" hidden>Click to add a corner or drag to pull handles. Shift snaps points to 45° and handles to an axis. Alt separates handles. Click the first point to close. Use arrows and Enter to add points. Escape cancels a drag or finishes the path.</p>
    <p id="path-help">Drag empty space to select vertices. Shift adds, Alt subtracts. Zoom in and drag to the edge to pan. Shift-click a square to toggle it. Drag a selected square to move the group. Drag a square or a round handle. Shift snaps to 45°. Alt fixes handles in place when moving a vertex or separates a dragged handle.
      Focus the drawing and use arrow keys to move the selected point. Escape cancels a drag.</p>
  </section>`
  const root = host.firstElementChild
  const svg = root.querySelector('svg')
  const [undo, redo, insert, closure, draw, zoom, all, ...nudges] = root.querySelectorAll('button')
  const [contours, vertices, parts] = root.querySelectorAll('select')
  const count = root.querySelector('output')
  const coords = root.querySelector('.coordinates')
  const abort = new AbortController()
  const on = (el, event, fn) => el.addEventListener(event, fn, { signal: abort.signal })
  let selected = 'b', part = 'anchor', pointer
  const group = new Set()
  const index = () => selected === null ? 0 : path.indexOf(selected)
  const current = () => path.vertex(index())
  const local = e => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse())

  let zoomed = false
  function setZoom(value) {
    zoomed = value
    svg.setAttribute('viewBox', zoomed ? '180 82.5 360 165' : '0 0 720 330')
    zoom.textContent = zoomed ? 'Fit path' : 'Zoom in'
  }
  on(zoom, 'click', () => { setZoom(!zoomed); render() })

  const autoPan = new AutoPanController({
    bounds: () => svg.getBoundingClientRect(),
    pan(delta) {
      const view = svg.viewBox.baseVal
      const scale = svg.getScreenCTM().a
      const x = Math.max(0, Math.min(720 - view.width, view.x - delta.x / scale))
      const y = Math.max(0, Math.min(330 - view.height, view.y - delta.y / scale))
      if (x === view.x && y === view.y) return autoPan.stop()
      view.x = x
      view.y = y
      updateMarquee()
    }
  })

  function selectVertices(ids) {
    group.clear()
    if (ids.length > 1) for (const id of ids) group.add(id)
    selected = ids[0] ?? null
    part = 'anchor'
  }

  const vertexSelection = {
    get items() { return group.size ? [...group] : selected === null ? [] : [selected] },
    isSelected(id) { return group.has(id) || selected === id },
    select(target, additive = false) {
      const ids = Array.isArray(target) ? target : [target]
      selectVertices(additive ? [...this.items, ...ids] : ids)
    },
    deselect(id) { selectVertices(this.items.filter(item => item !== id)) }
  }

  function beginMarquee(e, p) {
    const { clientX, clientY } = e
    pointer = { id:e.pointerId, clientX, clientY, shift:e.shiftKey, alt:e.altKey, selected, part }
    svg.setPointerCapture(e.pointerId)
    drag.pointerdown(pointer, { create: () => new MarqueeInteraction({
      start: point(p.x, p.y),
      selection: vertexSelection,
      threshold: 3,
      screenDistance: (_, input) => Math.hypot(input.clientX - clientX, input.clientY - clientY),
      mode: input => input.alt ? 'subtract' : input.shift ? 'add' : 'replace',
      hitTest(rect) {
        const ids = []
        for (let i = 0; i < path.size; i++) {
          const v = path.vertex(i)
          if (rect.contains(v.position)) ids.push(v.id)
        }
        return ids
      }
    }) })
    if (!pointer.shift && !pointer.alt) selectVertices([])
    render()
  }

  function updateMarquee() {
    const p = local(pointer)
    drag.pointerdrag({ ...pointer, pointer:point(p.x, p.y) })
    render()
  }

  function render() {
    if (editor.path !== path || editor.drawing) group.clear()
    path = editor.path
    for (const id of group) if (path.indexOf(id) < 0) group.delete(id)
    const busy = drag.active || pen.active
    const drawing = editor.drawing
    const blank = editor.fresh && !pen.active
    root.classList.toggle('drawing', drawing)
    svg.setAttribute('aria-describedby', drawing ? 'pen-help' : 'path-help')
    root.querySelector('.pen-help').hidden = !drawing
    root.querySelector('#path-help').hidden = drawing
    draw.textContent = drawing ? 'Finish path' : 'New path'
    draw.disabled = busy
    zoom.disabled = busy || drawing
    contours.disabled = drawing || busy
    if (contours.options.length !== editor.paths.length) {
      contours.replaceChildren(...editor.paths.map((_,i) => new Option(String(i+1), String(i))))
    }
    contours.selectedIndex = editor.paths.indexOf(path)
    if (drawing) {
      selected = pen.preview?.id ?? path.vertex(path.size - 1).id
      part = 'anchor'
    }
    if (index() < 0) selected = path.vertex(0).id
    if (!group.has(selected) || group.size < 2) group.clear()
    const v = current()
    if (part !== 'anchor' && !v[part]) part = 'anchor'
    if (vertices.options.length !== path.size || vertices.options[0]?.value !== path.vertex(0).id ||
        vertices.options[path.size-1]?.value !== path.vertex(path.size-1).id) {
      vertices.replaceChildren(...Array.from({ length: path.size }, (_, i) =>
        new Option(String(i+1), path.vertex(i).id)))
    }
    const empty = selected === null
    vertices.value = selected ?? ''
    parts.value = part
    sides.forEach((side,i) => { parts.options[i+1].disabled = !v[side] })
    vertices.disabled = busy || drawing
    for (const control of [parts, ...nudges]) control.disabled = busy || drawing || empty
    all.disabled = busy || drawing || path.size < 2
    all.textContent = group.size ? 'Clear group' : 'Select all vertices'
    closure.disabled = busy || blank || path.size < 2
    undo.disabled = busy || !history.canUndo
    redo.disabled = busy || !history.canRedo
    insert.disabled = empty || busy || drawing || (!path.closed && index() === path.size - 1)
    closure.textContent = path.closed ? 'Open path' : 'Close path'
    const quantity = path.size === 1 ? '1 vertex' : path.size + ' vertices'
    count.value = blank ? 'Place first point' : quantity + (path.closed ? ' · Closed' : ' · Open')
    if (empty) count.value += ' · 0 selected'
    if (group.size) count.value += ' · ' + group.size + ' selected'
    const pos = drawing && !pen.active ? cursor : position(v, part)
    coords.textContent = empty ? '' : 'X ' + Math.round(pos.x) + '   Y ' + Math.round(pos.y)
    const { d, lines } = svgGeometry(path)
    const scale = 1 / svg.getScreenCTM().a
    const dot = (i, side, p) => {
      const active = (!empty && i === index() && side === part) || (side === 'anchor' && group.has(path.vertex(i).id))
      const mark = side === 'anchor' ? '<rect x="-6" y="-6" width="12" height="12" rx="2"/>' : '<circle r="5"/>'
      return `<g transform="translate(${p.x} ${p.y}) scale(${scale})" data-vertex="${i}" data-part="${side}"
        class="${active ? 'chosen' : ''}">${mark}<circle r="12" fill="transparent" stroke="none"/></g>`
    }
    const marks = (empty ? [] : sides).filter(side => v[side]).map(side => {
      const h = position(v, side)
      return `<line x1="${v.position.x}" y1="${v.position.y}" x2="${h.x}" y2="${h.y}"/>` + dot(index(), side, h)
    })
    for (let i = 0; i < path.size; i++) marks.push(dot(i, 'anchor', path.vertex(i).position))
    const background = editor.background.map(item => `<path class="backdrop" d="${svgGeometry(item).d}"/>`).join('')
    const tip = drawing && !pen.active ? `<path class="guide"/><circle class="tip" cx="${cursor.x}" cy="${cursor.y}" r="${4*scale}"/>` : ''
    svg.innerHTML = background + tip + (blank ? '' : `<path class="contour" d="${d}" fill="${path.closed ? '#e5dffd' : 'none'}"/>
      ${lines.map((edge,i) => `<path data-edge="${i}" d="${edge}"/>`).join('')} ${marks.join('')}`)
    const rect = drag.current instanceof MarqueeInteraction && drag.current.rect
    if (rect) {
      const [x,y,width,height] = rect.to_xywh
      svg.insertAdjacentHTML('beforeend', `<rect class="marquee" x="${x}" y="${y}" width="${width}" height="${height}"/>`)
    }
    if (tip) guide(cursor)
  }

  // Hover changes only the guide. Keep the SVG hit targets and document intact.
  function guide(p) {
    const tip = svg.querySelector('.tip')
    if (!tip) return
    tip.setAttribute('cx', p.x)
    tip.setAttribute('cy', p.y)
    coords.textContent = 'X ' + Math.round(p.x) + '   Y ' + Math.round(p.y)
    if (editor.fresh) return
    const v = path.vertex(path.size - 1)
    const start = v.position, control = v.outgoing && position(v, 'outgoing')
    const end = [p.x,p.y]
    const edge = control ? 'C' + [control.x,control.y,...end,...end] : 'L' + end
    svg.querySelector('.guide').setAttribute('d', 'M' + [start.x,start.y] + edge)
  }

  function selectSplit(i, t) {
    if (t <= 0 || t >= 1) return
    group.clear()
    selected = split(i, t)
    part = 'anchor'
    render()
  }
  on(all, 'click', () => {
    selected ??= path.vertex(0).id
    part = 'anchor'
    if (group.size) group.clear()
    else for (let i = 0; i < path.size; i++) group.add(path.vertex(i).id)
    render()
  })
  on(vertices, 'change', () => { group.clear(); selected = vertices.value; part = 'anchor'; render() })
  on(parts, 'change', () => { group.clear(); part = parts.value; render() })
  on(insert, 'click', () => selectSplit(index(), 0.5))
  on(contours, 'change', () => { editor.select(contours.selectedIndex); part = 'anchor'; render() })
  on(draw, 'click', () => {
    if (editor.drawing) editor.finish()
    else { setZoom(false); editor.start() }
    render()
    svg.focus({preventScroll:true})
  })
  on(closure, 'click', () => { editor.finish(); toggle(); render() })
  function step(back) {
    const prior = editor.path
    if (back) history.undo()
    else history.redo()
    if (editor.path !== prior || editor.path.closed) editor.finish()
    render()
  }
  on(undo, 'click', () => step(true))
  on(redo, 'click', () => step(false))

  function nudge(i, amount) {
    if (selected === null) return
    const p = position(current(), part)
    begin(selected, part, undefined, group)
    drag.pointerdrag({ pointer: point(p.x + [-1,0,0,1][i]*amount, p.y + [0,-1,1,0][i]*amount) })
    drag.pointerup()
    render()
  }
  nudges.forEach((button,i) => on(button, 'click', () => nudge(i, 1)))
  on(svg, 'click', e => {
    const edge = e.target.dataset.edge
    if (editor.drawing || pointer || edge === undefined) return
    const i = Number(edge)
    const p = local(e)
    selectSplit(i, parameter(path.vertex(i), path.vertex((i + 1) % path.size), point(p.x, p.y)))
  })
  on(svg, 'pointerdown', e => {
    if (pointer || e.button !== 0 || !e.isPrimary) return
    svg.focus({ preventScroll: true })
    const p = local(e)
    const hit = e.target.closest('[data-vertex]')
    if (editor.drawing) {
      const closing = !editor.fresh && path.size > 1 && hit?.dataset.vertex === '0' && hit.dataset.part === 'anchor'
      cursor = clamp(p)
      editor.press(point(e.clientX, e.clientY), cursor, e.shiftKey, closing)
      pointer = { id:e.pointerId }
      svg.setPointerCapture(e.pointerId)
      render()
      return
    }
    if (!hit) {
      if (e.target.dataset.edge === undefined) beginMarquee(e, p)
      return
    }
    const id = path.vertex(Number(hit.dataset.vertex)).id
    const anchor = hit.dataset.part === 'anchor'
    pointer = { id:e.pointerId, selected, part }
    svg.setPointerCapture(e.pointerId)
    drag.pointerdown({ local:point(p.x,p.y), screen:point(e.clientX,e.clientY) }, {
      selection: {
        selection: vertexSelection, target: id,
        mode: anchor && e.shiftKey ? 'toggle' : 'replace',
        preserveGroup: anchor
      },
      create(start) {
        selected = id
        part = hit.dataset.part
        return translation(id, part, start, group)
      }
    })
    render()
  })
  function move(e) {
    if (!pointer && editor.drawing && e.isPrimary) {
      cursor = clamp(local(e))
      const from = editor.fresh ? null : path.vertex(path.size - 1).position
      guide(pen.place(cursor, from, e.shiftKey))
      return
    }
    if (pointer?.id !== e.pointerId) return
    if (drag.current instanceof MarqueeInteraction) {
      Object.assign(pointer, { clientX:e.clientX, clientY:e.clientY, shift:e.shiftKey, alt:e.altKey })
      updateMarquee()
      if (zoomed && drag.current.dragging) autoPan.update({x:e.clientX, y:e.clientY})
      return
    }
    if (pen.active) {
      cursor = clamp(local(e))
      editor.pull(point(e.clientX, e.clientY), cursor, {alt:e.altKey, shift:e.shiftKey})
      render()
      return
    }
    const q = local(e)
    drag.pointerdrag({ pointer:point(q.x, q.y), screen:point(e.clientX, e.clientY), alt:e.altKey, shift:e.shiftKey })
    render()
  }
  function finish(commit) {
    if (!pointer) return
    const gesture = pointer
    const { id } = gesture
    pointer = undefined
    if (svg.hasPointerCapture(id)) svg.releasePointerCapture(id)
    if (pen.active) editor.release(commit)
    else {
      autoPan.stop()
      if (commit) drag.pointerup()
      else {
        drag.cancel()
        selected = gesture.selected
        part = gesture.part
      }
    }
    render()
  }
  on(svg, 'pointermove', move)
  on(svg, 'pointerup', e => {
    if (pointer?.id !== e.pointerId) return
    move(e)
    finish(true)
  })
  for (const event of ['pointercancel','lostpointercapture']) {
    on(svg, event, e => { if (pointer?.id === e.pointerId) finish(false) })
  }
  on(svg, 'blur', () => finish(false))
  on(window, 'blur', () => finish(false))
  for (const event of ['keydown', 'keyup']) {
    on(svg, event, e => {
      if (!(drag.current instanceof MarqueeInteraction) || !['Alt','Shift'].includes(e.key)) return
      e.preventDefault()
      pointer.shift = e.shiftKey
      pointer.alt = e.altKey
      updateMarquee()
    })
  }
  on(root, 'keydown', e => {
    if (e.key === 'Escape' && pointer) { e.preventDefault(); finish(false); return }
    if (pointer) return
    if (editor.drawing && e.key === 'Escape') {
      e.preventDefault()
      editor.finish()
      render()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      step(!e.shiftKey)
    } else if (e.target === svg) {
      const i = ['ArrowLeft','ArrowUp','ArrowDown','ArrowRight'].indexOf(e.key)
      if (editor.drawing && e.key === 'Enter' && !e.repeat) {
        e.preventDefault()
        editor.press(cursor, cursor, e.shiftKey)
        editor.release(true)
        render()
      } else if (i >= 0) {
        e.preventDefault()
        const amount = e.shiftKey ? 10 : 1
        if (!editor.drawing) return nudge(i, amount)
        cursor = clamp(point(cursor.x + [-1,0,0,1][i]*amount, cursor.y + [0,-1,1,0][i]*amount))
        render()
      }
    }
  })
  const observer = new ResizeObserver(render)
  observer.observe(svg)
  render()
  return () => { observer.disconnect(); abort.abort(); finish(false); autoPan.destroy() }
}
