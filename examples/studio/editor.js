import { studioFiles } from './files.js'
import { sampleAssets, landscape as photo, mosaic as pattern } from '../bitmap-paints.js'
import { SolidPaint } from 'palka/paint'
import { CanvasPaint } from 'palka/canvas-paint'
import { nodesExtension } from './nodes.js'
import { paintFrame, frameGrip } from './transform.js'
import { penExtension } from './pen.js'
import { Camera, CameraControls, HandTool } from 'palka/camera'
import { CanvasSurface, CanvasPathCache } from 'palka/canvas'
import { CanvasPipeline } from 'palka/canvas-pipeline'
import { DomClipboard } from 'palka/dom-clipboard'
import { StudioClipboard } from './clipboard.js'
import { DomInput, observeSurface } from 'palka/dom'
import { FrameScheduler } from 'palka/frame'
import { Splitter } from 'palka/ui'
import { Point, Rectangle } from 'palka/geometry'
import { RenderLayers } from 'palka/rendering'
import { Renderer } from 'palka/scene'
import { Tools } from 'palka/tools'
import { Viewport } from 'palka/viewport'
import { Fill } from 'palka/appearance'
import { visible, colors, Figure, Group, figures, studioModel, drawingTools, preview } from './model.js'

function applyStroke(ctx,item,tolerance=0) {
  ctx.lineWidth = item.width + 2*tolerance
  ctx.lineCap = item.cap
  ctx.lineJoin = item.join
  ctx.miterLimit = item.miterLimit
  ctx.setLineDash(item.dash)
  ctx.lineDashOffset = item.dashOffset
}

class FigureRenderer extends Renderer {
  constructor(paths,paints) { super(); this.paths = paths; this.paints = paints }
  render({ctx}, node) {
    const curve = this.paths.get(node.geometry)
    const alpha = ctx.globalAlpha
    for (const item of node.appearance) {
      if (!visible(item)) continue
      const bounds = item.paint instanceof SolidPaint || item.paint.space === 'local' ? null : node.bbox
      const source = this.paints.resolve(ctx,item.paint,bounds)
      if (!source) continue
      ctx.globalAlpha = alpha * item.opacity
      ctx.globalCompositeOperation = 'source-over'
      if (item.blendMode !== 'normal') ctx.globalCompositeOperation = item.blendMode
      if (item instanceof Fill) {
        ctx.fillStyle = source
        ctx.fill(curve,item.rule)
      } else {
        applyStroke(ctx,item)
        ctx.strokeStyle = source
        ctx.stroke(curve)
      }
    }
  }
}

function highlight(ctx,node,zoom,paths) {
  if (node instanceof Group) {
    for (const child of node.children) highlight(ctx,child,zoom,paths)
    return
  }
  const local = paths.get(node.geometry)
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
  let dispose
  function replace(doc) {
    const stage = document.createDocumentFragment()
    const next = mountBoard(stage,extensions,doc,replace)
    const canvas = stage.querySelector('canvas')
    const previous = dispose
    dispose = next
    previous?.()
    host.append(stage)
    if (doc) canvas.focus({preventScroll:true})
  }
  replace()
  return () => dispose()
}

function mountBoard(host,extensions,opened,replace) {
  const panel = document.createElement('section')
  panel.className = 'studio palka-compact'
  panel.setAttribute('aria-label','Studio drawing editor')
  panel.innerHTML = `
    <div class="studio-row">
      <div role="group" aria-label="Document">
        <button type="button" data-file="open" aria-keyshortcuts="Control+O Meta+O">Open</button>
        <button type="button" data-file="save" aria-keyshortcuts="Control+S Meta+S">Save</button>
        <input hidden type="file" accept=".json,application/json" aria-label="Open Studio document">
      </div>
      <div role="group" aria-label="Drawing tools">
      </div>
      <div role="group" aria-label="Edit">
        <button data-do="group">Group</button><button data-do="ungroup">Ungroup</button><button data-do="rotate">Rotate 90°</button>
        <button data-do="convert">Convert to path</button><button data-do="duplicate">Duplicate</button><button data-do="undo">Undo</button><button data-do="redo">Redo</button><button data-do="remove">Delete</button>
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
      <div role="group" aria-label="Appearance">
        <button data-do="image">Image</button><button data-do="pattern">Pattern</button>
        <button data-do="layer" title="Apply a layered appearance">Layered</button>
        <button data-do="link" title="Share the first selected figure’s style">Link style</button>
        <button data-do="shared" aria-pressed="false" title="Apply appearance edits to every linked figure">Edit shared</button>
        <button data-do="detach">Detach</button>
      </div>
      <output></output>
      <div role="group" aria-label="Zoom">
        <button data-do="out" aria-label="Zoom out">−</button><span></span><button data-do="in" aria-label="Zoom in">+</button>
        <button data-do="fit">Fit</button>
      </div>
    </div>
    <p id="studio-help">V Move · N Nodes · H Hand · R Rectangle · E Ellipse · L Line · P Pen · Hold Space to pan · Wheel to zoom · Shift to constrain · Alt to draw from center · Escape to cancel</p>
    <p role="status" data-file-message hidden></p>
    <p data-hint hidden></p>
    <details><summary>Keyboard and selection</summary>
      <p>Focus the board. Enter adds a shape at the center. In Move, [ and ] cycle objects, Shift adds to the selection, and arrows move it. Shift + arrows moves ten units. Drag empty space for a selection box. Ctrl or ⌘ + A selects all. Alt-drag copies. Ctrl/⌘ + C, V and D copy, paste and duplicate. Copy and paste also work between Studio boards. Hold Ctrl/⌘ to bypass snapping. Drag a grip to resize, Shift keeps proportions and Alt scales from center. Drag the round grip to rotate. Shift snaps to 15°. Ctrl/⌘ + G groups, Ctrl/⌘ + Shift + G ungroups one level. Delete removes selected shapes. Ctrl or ⌘ + Z undoes, Shift redoes. In Hand, arrows pan. + and − zoom, 0 fits the drawing.</p>
    </details>`
  host.append(panel)
  const [canvas,overlay] = panel.querySelectorAll('canvas')
  const stage = canvas.parentElement
  let height
  const splitter = new Splitter({
    label: 'Drawing board height', orientation: 'horizontal',
    min: 240, max: () => Math.max(560, window.innerHeight), step: 10,
    value: () => height ?? Math.round(Math.max(340,Math.min(560,window.innerHeight * .52))),
    format: n => n + ' px',
    onPreview: n => { stage.style.height = n + 'px' },
    onCommit: n => { height = n }
  })
  stage.after(splitter.element)
  const resize = () => splitter.render()
  window.addEventListener('resize',resize)
  const art = new CanvasSurface(canvas.getContext('2d'))
  const guides = new CanvasSurface(overlay.getContext('2d'))
  const paths = new CanvasPathCache(g => g.geometryVersion ?? 0)
  // Imported IDs can coincide with the two gallery swatches.
  const swatch = paint => opened?.assets.get(paint.asset) ? paint.with({asset:crypto.randomUUID()}) : paint
  const landscape = swatch(photo), mosaic = swatch(pattern)
  const assets = sampleAssets(opened?.assets,landscape,mosaic)
  const doc = opened ?? {assets}
  const paints = new CanvasPaint({assets})
  const paint = new FigureRenderer(paths,paints)
  const hit = document.createElement('canvas').getContext('2d')
  function paintHit(node,{x,y},tolerance) {
    const curve = paths.get(node.geometry)
    for (const item of node.appearance) {
      if (!visible(item) || !paints.supports(item.paint)) continue
      if (item instanceof Fill) {
        if (hit.isPointInPath(curve,x,y,item.rule)) return true
      } else {
        applyStroke(hit,item,tolerance)
        if (hit.isPointInStroke(curve,x,y)) return true
      }
    }
    return false
  }
  const pipeline = new CanvasPipeline()
  pipeline.registerDefault(Figure,paint)
  const model = studioModel(opened?.nodes,paintHit)
  const {scene,selection,history,move,press,pick,add,remove,group,ungroup,rotate,convert,change,
    canLink,commonStyle,link,detach,recolor,layer,guides:matches,duplicate} = model
  const camera = new Camera({minZoom:0.02,maxZoom:64})
  const view = new Viewport({camera})
  const controls = new CameraControls(camera)
  const hand = new HandTool(controls,{fit:box => view.fit(box)})
  let shared = null
  let color = colors.Coral
  const api = {scene,selection,history,view,pipeline,paths,paints,assets,pick,add,remove,group,ungroup,rotate,change,color:() => color,refresh}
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
  const buttons = [...panel.querySelectorAll('button:not([data-file])')]
  const status = panel.querySelector('output')
  const percent = panel.querySelector('span')
  let draft, last, release, hover, initialized = false
  const center = () => new Point(view.width/2,view.height/2)
  function fit() {
    scene.root.updateWorldMatrix()
    let bounds = null
    for (const node of scene.root.children) {
      const box = node.world_visual_bbox
      if (box) bounds = bounds ? bounds.expand(box) : box
    }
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
      const candidate = node && (active === move || node?.path)
      if (candidate) highlight(ctx,node,zoom,paths)
      canvas.style.cursor = grip?.type === 'rotate' ? 'grab' : grip ? grip.axis+'-resize' : control || candidate ? 'move' : 'default'
    }
    if (active === move) paintFrame(ctx,selection.world_bbox,zoom,matches,visible,grip?.type==='rotate' ? 'rotate' : grip?.axis)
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
    const leaves = figures(nodes)
    const style = active === move ? commonStyle(leaves) : null
    if (shared !== style) shared = null
    const ink = active === move && leaves.length ? leaves[0].color : color
    const mixed = active === move && leaves.some(n => n.color !== ink)
    for (const button of buttons) {
      const {tool,color:swatch,do:action} = button.dataset
      if (tool || swatch) button.setAttribute('aria-pressed',String(tool ? tool === active.name : !mixed && ink === swatch))
      if (action === 'shared') button.setAttribute('aria-pressed',String(!!shared))
      button.disabled = !!last ||
        (action === 'group' && (active !== move || nodes.length<2)) ||
        (action === 'ungroup' && (active !== move || !nodes.some(n=>n instanceof Group))) ||
        (action === 'rotate' && (active !== move || !nodes.length)) ||
        (action === 'shared' && !style) ||
        (action === 'link' && (active !== move || !canLink(leaves))) ||
        (action === 'detach' && (active !== move || !leaves.some(n => n.shape.style))) ||
        (['layer','image','pattern'].includes(action) && (active !== move || !nodes.length)) || ((action === 'remove' || action === 'duplicate') && !nodes.length) ||
        (action === 'convert' && !nodes.some(n => n.geometry?.toPath)) ||
        (action === 'undo' && !history.canUndo) || (action === 'redo' && !history.canRedo)
    }
    const label = nodes.length === 1 ? title(nodes[0].kind)+' selected' : nodes.length+' selected'
    const count = scene.root.children.length
    const message = label+' · '+count+(count===1 ? ' object' : ' objects')+(style ? shared ? ' · Editing shared style' : ' · Linked' : '')
    if (message !== status.textContent) status.textContent = message
    layers.invalidate(overlayLayer)
    frames.request()
  }
  const actions = {
    in: () => camera.zoomAt(center(),1.25), out: () => camera.zoomAt(center(),0.8),
    convert() {
      convert()
      tools.activate(selection.items.length === 1 ? 'nodes' : 'move')
    },
    image:()=>recolor(landscape,!!shared), pattern:()=>recolor(mosaic,!!shared),
    link, detach, layer:() => layer(!!shared),
    shared:() => { shared = shared ? null : commonStyle() },
    group, ungroup, rotate:()=>rotate(Math.PI/2),
    fit, remove, duplicate, undo: () => history.undo(), redo: () => history.redo()
  }
  for (const button of buttons) {
    button.type = 'button'
    button.onclick = () => {
      const {tool,color:swatch,do:action} = button.dataset
      if (tool) tools.activate(tool)
      else if (swatch) {
        color = swatch
        if (tools.active === move) recolor(color,!!shared)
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
      if (draft.kind !== 'line' || draft.geometry.dx || draft.geometry.dy) add(draft)
    }
    draft = last = null
    refresh()
  }
  const input = new DomInput(canvas,{
    dragThreshold:0, toWorld:(x,y) => view.toWorld(x,y),
    dblclick(e) {
      if (tools.active !== move) return
      const node = pick(sample(e),view.zoom)
      if (!node?.path) return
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
  const files = studioFiles(panel,doc,model,{
    replace,pending:()=>!!last || extensionsList.some(tool=>tool.pending)
  })
  canvas.onkeydown = e => {
    if (files.shortcut(e)) return
    const key = e.key.toLowerCase()
    const primary = e.ctrlKey || e.metaKey
    if (key === 'escape') {
      if (last) input.cancel()
      else if (release) endHand()
      else if (!tools.cancel()) { tools.activate('move'); selection.clear() }
    } else if (last) {
      if (['Alt','Shift','Meta','Control'].includes(e.key)) drag(modified(e))
      else if (![' ','z','a','g'].includes(key)) return
    } else if (tools.active.keydown?.(e)) {
      e.preventDefault()
      refresh()
      return
    } else if (primary && key === 'z') actions[e.shiftKey ? 'redo' : 'undo']()
    else if (primary && key === 'g' && tools.active === move) {
      if (!e.repeat) actions[e.shiftKey ? 'ungroup' : 'group']()
    }
    // macOS only dispatches native clipboard events for Command shortcuts.
    else if (e.ctrlKey && !e.metaKey && /Mac/.test(navigator.platform) && (key === 'c' || key === 'v')) {
      if (key === 'c') clipboard.copyLocal()
      else model.paste()
    }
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
      if (nodes.length) {
        const node = nodes[(next+nodes.length)%nodes.length]
        selection.select(node,e.shiftKey)
        if (node.world_bbox) camera.reveal(node.world_bbox,new Rectangle(0,0,view.width,view.height))
      }
    } else if (Object.hasOwn(arrows,e.key)) {
      const delta = new Point(...arrows[e.key])
      if (tools.active === hand) camera.panBy(delta.multiply(-48))
      else change(node => node.translate(delta.multiply(e.shiftKey ? 10 : 1)))
    } else return
    e.preventDefault()
    refresh()
  }
  const clipboard = new StudioClipboard(model,doc)
  const bridge = new DomClipboard(canvas,{
    copy(transfer) {
      if (last) return false
      try {
        const text = clipboard.copy()
        if (!text) return false
        transfer.setData('text/plain',text)
        return true
      } catch { status.textContent = 'Could not copy selection'; return false }
    },
    paste(data) {
      if (last) return false
      try {
        if (!clipboard.paste(data.getText())) return false
        refresh()
        return true
      } catch { status.textContent = 'Could not paste this selection'; return true }
    }
  })
  bridge.attach()
  const stopAssets = assets.watch(invalidateScene)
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
    files.dispose()
    bridge.destroy()
    input.dispose()
    endHand()
    window.removeEventListener('resize',resize)
    splitter.destroy()
    stopSize()
    stopView()
    stopScene()
    stopAssets()
    tools.dispose()
    for (const tool of extensionsList) tool.dispose?.()
    selection.clear()
    for (const node of [...scene.root.children]) scene.remove(node,true)
    scene.dispose()
    assets.dispose()
    view.destroy()
    frames.destroy()
    panel.remove()
  }
}
