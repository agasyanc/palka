import { nodesExtension } from './nodes.js'
import { paintFrame, frameGrip } from './transform.js'
import { Contour, penExtension } from './pen.js'
import { Camera, CameraControls, HandTool } from 'palka/camera'
import { CanvasSurface } from 'palka/canvas'
import { CanvasPipeline } from 'palka/canvas-pipeline'
import { DomInput, observeSurface } from 'palka/dom'
import { FrameScheduler } from 'palka/frame'
import { Point } from 'palka/geometry'
import { RenderLayers } from 'palka/rendering'
import { Renderer } from 'palka/scene'
import { Tools } from 'palka/tools'
import { Viewport } from 'palka/viewport'
import { colors, Figure, studioModel, drawingTools, preview } from './model.js'

function trace(sink,{kind,w,h}) {
  if (kind === 'rectangle') sink.rect(0,0,w,h)
  else if (kind === 'ellipse') sink.ellipse(w/2,h/2,w/2,h/2,0,0,Math.PI*2)
  else {
    sink.moveTo(0,0)
    sink.lineTo(w,h)
  }
}

class Paint extends Renderer {
  render({ctx}, node) {
    ctx.fillStyle = ctx.strokeStyle = node.color
    ctx.beginPath()
    trace(ctx,node)
    if (node.kind !== 'line') return ctx.fill()
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.stroke()
  }
}

function highlight(ctx,node,zoom) {
  const local = new Path2D()
  if (node instanceof Contour) node.path.writeTo(local)
  else trace(local,node)
  const {a,b,c,d,tx,ty} = node.worldMatrix
  const path = new Path2D()
  path.addPath(local,{a,b,c,d,e:tx,f:ty})
  ctx.save()
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.strokeStyle = '#ffffffdf'
  ctx.lineWidth = 4/zoom
  ctx.stroke(path)
  ctx.strokeStyle = '#1261ed'
  ctx.lineWidth = 2/zoom
  ctx.stroke(path)
  ctx.restore()
}

const defaultKeys = {v:'move',h:'hand',r:'rectangle',e:'ellipse',l:'line'}
const arrows = {ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}
const title = name => name[0].toUpperCase()+name.slice(1)
const sample = event => ({...event, ...event.modifiers, pointer:new Point(event.worldX,event.worldY)})

export function mountStudio(host, {extensions = []} = {}) {
  const panel = document.createElement('section')
  panel.className = 'studio'
  panel.setAttribute('aria-label','Studio drawing editor')
  panel.innerHTML = `
    <div class="studio-row">
      <div role="group" aria-label="Drawing tools">
      </div>
      <div role="group" aria-label="Edit">
        <button data-do="duplicate">Duplicate</button><button data-do="undo">Undo</button><button data-do="redo">Redo</button><button data-do="remove">Delete</button>
      </div>
    </div>
    <div class="studio-stage">
      <canvas tabindex="0" aria-label="Drawing board" aria-describedby="studio-help"></canvas>
      <canvas aria-hidden="true"></canvas>
    </div>
    <div class="studio-row">
      <div role="group" aria-label="Drawing color">
        ${Object.entries(colors).map(([name,value]) =>
          `<button aria-label="${name}" title="${name}" style="--paint:${value}" data-color="${value}"></button>`).join('')}
      </div>
      <output></output>
      <div role="group" aria-label="Zoom">
        <button data-do="out" aria-label="Zoom out">−</button><span></span><button data-do="in" aria-label="Zoom in">+</button>
        <button data-do="fit">Fit</button>
      </div>
    </div>
    <p id="studio-help">V Move · N Nodes · H Hand · R Rectangle · E Ellipse · L Line · P Pen · Hold Space to pan · Wheel to zoom · Shift to constrain · Alt to draw from center · Escape to cancel</p>
    <p data-hint hidden></p>
    <details><summary>Keyboard and selection</summary>
      <p>Focus the board. Enter adds a shape at the center. In Move, [ and ] cycle objects, Shift adds to the selection, and arrows move it. Shift + arrows moves ten units. Drag empty space for a selection box. Ctrl or ⌘ + A selects all. Alt-drag copies. Ctrl/⌘ + C, V and D copy, paste and duplicate in this board. Hold Ctrl/⌘ to bypass snapping. Drag a grip to resize, Shift keeps proportions and Alt scales from center. Delete removes selected shapes. Ctrl or ⌘ + Z undoes, Shift redoes. In Hand, arrows pan. + and − zoom, 0 fits the drawing.</p>
    </details>`
  host.append(panel)
  const [canvas,overlay] = panel.querySelectorAll('canvas')
  const art = new CanvasSurface(canvas.getContext('2d'))
  const guides = new CanvasSurface(overlay.getContext('2d'))
  const paint = new Paint()
  const pipeline = new CanvasPipeline()
  pipeline.registerDefault(Figure,paint)
  const {scene,selection,history,move,press,pick,add,remove,change,guides:matches,copy,paste,duplicate} = studioModel()
  const camera = new Camera({minZoom:0.02,maxZoom:64})
  const view = new Viewport({camera})
  const controls = new CameraControls(camera)
  const hand = new HandTool(controls,{fit:box => view.fit(box)})
  let color = colors.Coral
  const api = {scene,selection,history,view,pipeline,pick,add,remove,change,color:() => color,refresh}
  const extensionsList = [penExtension,nodesExtension,...extensions].map(create => create(api))
  const shapes = drawingTools(() => color)
  const tools = new Tools(api,[move,hand,...shapes,...extensionsList])
  const shortcuts = new Map(Object.entries(defaultKeys))
  for (const tool of tools.items) {
    const button = document.createElement('button')
    button.dataset.tool = tool.name
    button.textContent = tool.label ?? title(tool.name)
    const key = tool.shortcut?.toLowerCase()
    if (key) {
      if (!/^[a-z]$/.test(key) || shortcuts.has(key)) throw Error('Invalid or duplicate shortcut: '+key)
      shortcuts.set(key,tool.name)
    }
    const binding = [...shortcuts].find(([,name]) => name === tool.name)?.[0]
    if (binding) button.title = button.textContent+' ('+binding.toUpperCase()+')'
    panel.querySelector('[aria-label="Drawing tools"]').append(button)
  }
  const hint = panel.querySelector('[data-hint]')
  const layers = new RenderLayers()
  const overlayLayer = {render:drawOverlay}
  layers.add({render:drawScene})
  layers.add(overlayLayer)
  const frames = new FrameScheduler(() => layers.render(view.renderView()))
  function invalidateScene() {
    layers.invalidate()
    frames.request()
  }
  const buttons = [...panel.querySelectorAll('button')]
  const status = panel.querySelector('output')
  const percent = panel.querySelector('span')
  let draft, last, release, hover, initialized = false
  const center = () => new Point(view.width/2,view.height/2)
  function fit() {
    scene.root.updateWorldMatrix()
    const bounds = scene.root.children.reduce((box,n) => box ? box.expand(n.world_bbox) : n.world_bbox,null)
    if (bounds) view.fit(bounds,{padding:48,maxZoom:2,emptyExtent:100})
    else view.center(new Point(),1)
  }

  function drawScene(frame) {
    scene.root.updateWorldMatrix()
    const {zoom,matrix} = frame
    const step = 24 * zoom * 2 ** -Math.floor(Math.log2(zoom))
    canvas.style.backgroundSize = step+'px '+step+'px'
    canvas.style.backgroundPosition = (view.pan.x%step-step/2)+'px '+(view.pan.y%step-step/2)+'px'
    pipeline.render({ctx:art.beginFrame(matrix),view:frame},scene.root)
    percent.textContent = Math.round(zoom*100)+'%'
  }
  function drawOverlay({matrix,zoom,rect:visible}) {
    const ctx = guides.beginFrame(matrix)
    if (draft) {
      ctx.save()
      ctx.translate(draft.position.x,draft.position.y)
      ctx.globalAlpha = 0.8
      paint.render({ctx},draft)
      ctx.restore()
    }
    ctx.lineWidth = 1.6/zoom
    ctx.strokeStyle = '#164ed7'
    const active = tools.active
    const pointer = !last && hover ? view.toWorld(hover.screenX,hover.screenY) : null
    let grip
    if (active === move || active.name === 'nodes') {
      if (pointer && active === move) grip = frameGrip(selection.world_bbox,pointer,zoom)
      const control = pointer && active.controlAt?.(pointer)
      const node = pointer && !grip && !control && pick({pointer},zoom)
      const candidate = node && (active === move || node instanceof Contour)
      if (candidate) highlight(ctx,node,zoom)
      canvas.style.cursor = grip ? grip.axis+'-resize' : control || candidate ? 'move' : 'default'
    }
    if (active === move) paintFrame(ctx,selection.world_bbox,zoom,matches,visible,grip?.axis)
    else if (tools.active.name !== 'nodes') {
      for (const node of selection.items) ctx.strokeRect(...node.world_bbox.expanded(4/zoom).to_xywh)
    }
    if (tools.active.renderOverlay) {
      ctx.save()
      try { tools.active.renderOverlay(ctx,{matrix,zoom,pointer}) }
      finally { ctx.restore() }
    }
    const rect = move.current?.rect
    if (rect) {
      ctx.fillStyle = '#3566f31a'
      ctx.fillRect(...rect.to_xywh)
      ctx.strokeRect(...rect.to_xywh)
    }
  }
  function refresh() {
    const active = tools.active
    const nodes = selection.items
    canvas.style.cursor = active.cursor ?? (active === move ? 'default' : 'crosshair')
    hint.hidden = !active.hint
    if (hint.textContent !== (active.hint ?? '')) hint.textContent = active.hint ?? ''
    const ink = active === move && nodes.length ? nodes[0].color : color
    const mixed = active === move && nodes.some(n => n.color !== ink)
    for (const button of buttons) {
      const {tool,color:swatch,do:action} = button.dataset
      if (tool || swatch) button.setAttribute('aria-pressed',String(tool ? tool === active.name : !mixed && ink === swatch))
      button.disabled = !!last || ((action === 'remove' || action === 'duplicate') && !nodes.length) ||
        (action === 'undo' && !history.canUndo) || (action === 'redo' && !history.canRedo)
    }
    const label = nodes.length === 1 ? title(nodes[0].kind)+' selected' : nodes.length+' selected'
    const message = label+' · '+scene.root.children.length+' objects'
    if (message !== status.textContent) status.textContent = message
    layers.invalidate(overlayLayer)
    frames.request()
  }
  const actions = {
    in: () => camera.zoomAt(center(),1.25), out: () => camera.zoomAt(center(),0.8),
    fit, remove, duplicate, undo: () => history.undo(), redo: () => history.redo()
  }
  for (const button of buttons) {
    button.type = 'button'
    button.onclick = () => {
      const {tool,color:swatch,do:action} = button.dataset
      if (tool) tools.activate(tool)
      else if (swatch) {
        color = swatch
        if (tools.active === move) change(node => node.applySnapshot({position:node.position,color}))
      } else actions[action]()
      canvas.focus({preventScroll:true})
      refresh()
    }
  }

  function down(input) {
    const tool = tools.active
    last = input
    if (tool === move) {
      scene.root.updateWorldMatrix()
      press(input,view.zoom,frameGrip(selection.world_bbox,input.pointer,view.zoom))
    } else tool.pointerdown?.(input)
    refresh()
  }
  function drag(input) {
    const tool = tools.active
    last = input
    if (!shapes.includes(tool)) tool.pointerdrag?.(input)
    else {
      tool.setConstraints(input.shift,input.alt)
      tool.pointerdrag(input)
      draft = tool.dragging ? preview(tool,input) : null
    }
    if (tool === move) refresh()
    else if (tool !== hand) {
      layers.invalidate(overlayLayer)
      frames.request()
    }
  }
  function up(input) {
    const tool = tools.active
    if (tool === move) move.pointerup(input)
    else if (!shapes.includes(tool)) tool.pointerup?.(input)
    else {
      drag(input)
      draft ??= tool.preview
      tool.pointerup()
      if (draft.kind !== 'line' || draft.w || draft.h) add(draft)
    }
    draft = last = null
    refresh()
  }
  const input = new DomInput(canvas,{
    dragThreshold:0, toWorld:(x,y) => view.toWorld(x,y),
    dblclick(e) {
      if (tools.active !== move) return
      const node = pick(sample(e),view.zoom)
      if (!(node instanceof Contour)) return
      selection.select(node)
      tools.activate('nodes')
      refresh()
    },
    pointermove(e) {
      hover = e
      tools.active.pointermove?.(sample(e))
      if (tools.active === move || tools.active.name === 'nodes' || tools.active.pointermove) {
        layers.invalidate(overlayLayer)
        frames.request()
      }
    },
    pointerdown(e) { hover = null; canvas.focus({preventScroll:true}); down(sample(e)) },
    pointerdrag:e => drag(sample(e)), pointerup(e) {
      if (e.pointerType === 'mouse' && view.width > e.screenX && e.screenX >= 0 && view.height > e.screenY && e.screenY >= 0) hover = e
      up(sample(e))
    },
    pointercancel() { tools.cancel(); draft = last = null; refresh() },
    wheel(e,raw) {
      raw.preventDefault()
      if (!last) controls.wheel(e,'zoom')
    }
  })
  canvas.onpointerleave = () => {
    hover = null
    layers.invalidate(overlayLayer)
    frames.request()
  }
  input.attach()
  function endHand() {
    if (!release) return
    input.cancel()
    release()
    release = null
    refresh()
  }
  canvas.onblur = () => { input.cancel(); endHand() }
  function modified(e) {
    return {...last,shift:e.shiftKey,alt:e.altKey,ctrl:e.ctrlKey,meta:e.metaKey,primary:e.ctrlKey || e.metaKey}
  }
  canvas.onkeyup = e => {
    if (e.code === 'Space') endHand()
    else if (last && ['Alt','Shift','Meta','Control'].includes(e.key)) drag(modified(e))
  }
  canvas.onkeydown = e => {
    const key = e.key.toLowerCase()
    const primary = e.ctrlKey || e.metaKey
    if (key === 'escape') {
      if (last) input.cancel()
      else if (release) endHand()
      else if (!tools.cancel()) { tools.activate('move'); selection.clear() }
    } else if (last) {
      if (['Alt','Shift','Meta','Control'].includes(e.key)) drag(modified(e))
      else if (![' ','z','a'].includes(key)) return
    } else if (tools.active.keydown?.(e)) {
      e.preventDefault()
      refresh()
      return
    } else if (primary && key === 'z') actions[e.shiftKey ? 'redo' : 'undo']()
    else if (primary && key === 'c') copy()
    else if (primary && key === 'v') paste()
    else if (primary && key === 'd') duplicate()
    else if (primary && key === 'a') { tools.activate('move'); selection.select(scene.root.children) }
    else if (primary) return
    else if (key === ' ') {
      api.temporary = true
      try { release ??= tools.temporary(hand) }
      finally { api.temporary = false }
    }
    else if (shortcuts.has(key)) tools.activate(shortcuts.get(key))
    else if (key === 'delete' || key === 'backspace') remove()
    else if (key === '0') fit()
    else if (key === '+' || key === '=') actions.in()
    else if (key === '-') actions.out()
    else if (key === 'enter' && shapes.includes(tools.active)) {
      const {x,y} = center()
      const world = view.toWorld(x,y)
      const p = sample({screenX:x,screenY:y,worldX:world.x,worldY:world.y})
      down(p)
      up(p)
    } else if (key === '[' || key === ']') {
      const nodes = scene.root.children
      const i = nodes.indexOf(selection.items.at(-1))
      tools.activate('move')
      const next = key === ']' ? i+1 : (i < 0 ? -1 : i-1)
      if (nodes.length) selection.select(nodes[(next+nodes.length)%nodes.length],e.shiftKey)
    } else if (Object.hasOwn(arrows,e.key)) {
      const delta = new Point(...arrows[e.key])
      if (tools.active === hand) camera.panBy(delta.multiply(-48))
      else change(node => node.translate(delta.multiply(e.shiftKey ? 10 : 1)))
    } else return
    e.preventDefault()
    refresh()
  }
  const stopScene = scene.watch('update',invalidateScene)
  const stopView = view.watch('change',invalidateScene)
  window.addEventListener('blur',endHand)
  const stopSize = observeSurface(canvas.parentElement,size => {
    art.resize(size)
    guides.resize(size)
    view.resize(size.width,size.height)
    if (!initialized && size.width && size.height) { initialized = true; fit() }
    invalidateScene()
  })
  refresh()
  return () => {
    window.removeEventListener('blur',endHand)
    input.dispose()
    endHand()
    stopSize()
    stopView()
    stopScene()
    tools.dispose()
    for (const tool of extensionsList) tool.dispose?.()
    selection.clear()
    scene.dispose()
    view.destroy()
    frames.destroy()
    panel.remove()
  }
}
