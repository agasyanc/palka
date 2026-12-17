import { sampleAssets, landscape, mosaic } from './bitmap-paints.js'
import { LinearGradient, RadialGradient, ConicGradient, GradientStop, paintTransform } from 'palka/paint'
import { CanvasPaint } from 'palka/canvas-paint'
import { CanvasSurface } from 'palka/canvas'
import { observeSurface } from 'palka/dom'
import { Point, Matrix } from 'palka/geometry'
import { GizmoGroup, nearestHandle } from 'palka/gizmo'
import { InteractionController } from 'palka/interaction'
import { Transaction, History } from 'palka/history'
import { Curve, Track, EvaluationContext, PropertyAddress } from 'palka/animation'
import { Property, ValueType } from 'palka/properties'

const clamp = (x,min=0,max=1) => Math.min(max,Math.max(min,x))
const offset = new Property('offset',ValueType.number,stop=>stop.offset)

function gradient(kind,stops) {
  const center = {x:.44,y:.5}
  if (kind === 'radial') return new RadialGradient({center,radius:.4,stops})
  if (kind === 'conic') return new ConicGradient({center,angle:0,stops})
  return new LinearGradient({start:{x:.13,y:.72},end:{x:.87,y:.28},stops})
}

export class PaintModel {
  history = new History()
  paint = gradient('linear',['#241663','#6941de','#fa617c','#ffda7c'].map((color,i)=>({
    id:'s'+i, color, offset:[0,.34,.68,1][i]
  })))
  selected = 's2'
  bitmap = null
  get current() { return this.bitmap ?? this.paint }
  get stop() { return this.paint.getStop(this.selected) }
  captureSnapshot() { return {paint:this.paint,selected:this.selected,bitmap:this.bitmap} }
  applySnapshot({paint,selected,bitmap}) { this.paint = paint; this.selected = selected; this.bitmap = bitmap }
  change(fn) { new Transaction().run(this.history,[this],fn) }
  switchTo(kind) {
    if (kind === this.current.kind) return
    this.change(()=>{
      this.bitmap = kind === 'image' ? landscape : kind === 'pattern' ? mosaic : null
      if (!this.bitmap && kind !== this.paint.kind) this.paint = gradient(kind,this.paint.stops)
    })
  }
  transform(matrix) {
    this.change(()=>{this.bitmap = this.bitmap.with({transform:matrix.multiply(this.bitmap.transform)})})
  }
  update(patch) { this.change(()=>{this.paint = this.paint.updateStop(this.selected,patch)}) }
  remove() {
    if (this.paint.stops.length <= 2) return
    this.change(()=>{
      const index = this.paint.stops.indexOf(this.stop)
      this.paint = this.paint.removeStop(this.selected)
      this.selected = this.paint.stops[Math.max(0,index-1)].id
    })
  }
}

// The strip stays linear even for circular paints, so coincident stops remain editable.
export class GradientGizmo {
  constructor(paint,box,selected) {
    this.box = box
    this.matrix = paintTransform(paint,box)
    const a = this.matrix.transformPoint(paint.start ?? paint.center)
    const size = Math.min(box.width,box.height)
    // Keep a reachable angle control even when the center is near a corner.
    const radius = paint.kind === 'conic' ?
      Math.max(12,Math.min(.32*size,a.x-12,a.y-12,box.width-a.x-12,box.height-a.y-12)) :
      Math.min(size*(paint.radius ?? 0),box.width-a.x-12)
    const b = paint.end ? this.matrix.transformPoint(paint.end) :
      a.add(Point.from_angle(paint.angle ?? 0,radius))
    this.handles = [{type:'origin',position:a},{type:'extent',position:b}]
    this.y = box.height+38
    this.width = box.width-36
    this.stops = paint.stops.map(stop=>({
      type:'stop',stop,position:new Point(18+this.width*stop.offset,this.y)
    })).sort((a,b)=>Number(b.stop.id===selected)-Number(a.stop.id===selected))
    this.group = new GizmoGroup([
      {hitTest:({point,tolerance})=>nearestHandle(this.stops,point,tolerance)},
      {hitTest:({point,tolerance})=>nearestHandle(this.handles,point,tolerance)},
      {hitTest:({point})=>Math.abs(point.y-this.y)<=16 && point.x>=18 && point.x<=box.width-18 ?
        {type:'add',position:point} : null}
    ])
  }
  hitTest(query) { return this.group.hitTest(query) }
  offsetAt(p) { return clamp((p.x-18)/this.width) }
  move(paint,type,p) {
    const {width,height} = this.box
    const inside = new Point(clamp(p.x,16,width-16),clamp(p.y,16,height-16))
    const local = this.matrix.inverted().transformPoint(inside)
    if (paint.kind === 'linear') return paint.with(type === 'origin' ? {start:local} : {end:local})
    const r = Math.min(width,height)
    if (type === 'origin') {
      if (paint.kind === 'conic') {
        return paint.with({center:this.matrix.inverted().transformPoint(new Point(
          clamp(p.x,30,width-30),clamp(p.y,30,height-30)))})
      }
      const delta = this.handles[1].position.subtract(this.handles[0].position)
      const x = clamp(p.x,16-Math.min(0,delta.x),width-16-Math.max(0,delta.x))
      const y = clamp(p.y,16-Math.min(0,delta.y),height-16-Math.max(0,delta.y))
      return paint.with({center:this.matrix.inverted().transformPoint(new Point(x,y))})
    }
    const d = inside.subtract(this.handles[0].position)
    if (paint.kind === 'radial') return paint.with({radius:Math.max(14,d.x)/r})
    return paint.with({angle:Math.atan2(d.y,d.x)})
  }
}

// A press, optional insertion and any number of previews form one transaction.
export function paintDrag(model,gizmo,hit,press) {
  const edit = new Transaction()
  const shift = hit.position.subtract(press)
  let base
  return {
    begin() {
      if (hit.type === 'stop') model.selected = hit.stop.id
      edit.begin([model])
      if (hit.type === 'add') {
        const stop = new GradientStop({offset:gizmo.offsetAt(press),color:model.stop.color})
        model.paint = model.paint.addStop(stop)
        model.selected = stop.id
      }
      base = model.paint
    },
    update(pointer) {
      const p = pointer.add(shift)
      model.paint = pointer.equals(press) ? base :
        hit.type === 'add' || hit.type === 'stop' ?
          base.updateStop(model.selected,{offset:gizmo.offsetAt(p)}) : gizmo.move(base,hit.type,p)
    },
    cancel() { edit.cancel() },
    commit() { edit.commit(model.history) }
  }
}

export function bitmapDrag(model,press) {
  const edit = new Transaction(), base = model.bitmap
  return {
    begin() { edit.begin([model]) },
    update(point) {
      const delta = point.subtract(press)
      model.bitmap = base.with({transform:Matrix.translation(delta.x,delta.y).multiply(base.transform)})
    },
    cancel() { edit.cancel() },
    commit() { edit.commit(model.history) }
  }
}

export function previewTrack(paint,id) {
  const address = new PropertyAddress('sample',offset,{path:['paint','stops',id]})
  const stop = paint.getStop(id)
  const track = new Track(address,[stop.offset,stop.offset > .5 ? .12 : .88,stop.offset].map((value,i)=>({
    value,time:i*2,curve:Curve.easeInOut
  })))
  const frame = new EvaluationContext(0,[track])
  return time=>paint.updateStop(id,{offset:frame.at(time).read(address,stop)})
}

function draw(ctx,paints,paint,gizmo,focus) {
  const {box,handles,stops,width,y} = gizmo
  ctx.fillStyle = paints.resolve(ctx,paint,box)
  ctx.beginPath()
  ctx.roundRect(0,0,box.width,box.height,14)
  ctx.fill()
  const [a,b] = handles.map(h=>h.position)
  ctx.beginPath()
  ctx.moveTo(a.x,a.y)
  ctx.lineTo(b.x,b.y)
  if (paint.kind !== 'linear') {
    ctx.moveTo(a.x+a.distance(b),a.y)
    ctx.arc(a.x,a.y,a.distance(b),0,2*Math.PI)
  }
  ctx.strokeStyle = '#21183688'
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.strokeStyle = 'white'
  ctx.lineWidth = 1.5
  ctx.stroke()
  function knob(p,r,color,selected) {
    ctx.beginPath()
    ctx.arc(p.x,p.y,r,0,Math.PI*2)
    ctx.fillStyle = color
    ctx.fill()
    ctx.strokeStyle = '#211836'
    ctx.lineWidth = selected ? 8 : 5
    ctx.stroke()
    ctx.strokeStyle = 'white'
    ctx.lineWidth = selected ? 4 : 3
    ctx.stroke()
  }
  knob(a,8,'#251f37',focus==='origin')
  knob(b,8,'#fff',focus==='extent')
  const strip = ctx.createLinearGradient(18,0,18+width,0)
  for (const stop of paint.orderedStops()) strip.addColorStop(stop.offset,stop.color.toHexString())
  ctx.fillStyle = strip
  ctx.beginPath()
  ctx.roundRect(18,y-9,width,18,9)
  ctx.fill()
  for (let i=stops.length-1;i>=0;i--)
    knob(stops[i].position,i ? 10 : 13,stops[i].stop.color.toHexString(),i===0)
}

export function mountPaint(host) {
  host.innerHTML = `<section class="demo paint-lab" aria-label="Paint editor">
    <div class="actions">
      <label>Paint <select data-kind>
        <option value="linear">Linear</option><option value="radial">Radial</option><option value="conic">Conic</option>
        <option value="image">Image</option><option value="pattern">Pattern</option>
      </select></label>
      <button data-undo>Undo</button><button data-redo>Redo</button>
    </div>
    <canvas tabindex="0" aria-label="Paint preview and controls" aria-describedby="paint-help"></canvas>
    <div class="actions" data-bitmap hidden>
      <label>Fit <select data-fit><option value="cover">Cover</option><option value="contain">Contain</option>
        <option value="stretch">Stretch</option><option value="none">Original size</option></select></label>
      <label>Repeat <select data-repeat><option value="repeat">Both axes</option><option value="repeat-x">Horizontal</option>
        <option value="repeat-y">Vertical</option><option value="no-repeat">Once</option></select></label>
      <button data-rotate>Rotate 15°</button><button data-smaller>Smaller</button><button data-larger>Larger</button>
      <button data-restore>Reset transform</button>
    </div>
    <div class="actions" data-stops>
      <select aria-label="Selected stop" data-stop></select>
      <label>Color <input type="color"></label>
      <label>Position <input type="number" min="0" max="100" step="any"> %</label>
      <button data-add>Add stop</button><button data-remove>Remove</button>
    </div>
    <div class="paint-time">
      <button data-play>Play</button><button data-reset>Stop</button>
      <input type="range" min="0" max="4" step="0.01" value="0" aria-label="Preview time">
      <output aria-live="off">0.00 s</output>
    </div>
    <p id="paint-help">Drag the handles or click the strip to add a stop. On the canvas, use A and B to select a handle, S for the stop, and arrows to move. Escape cancels a drag or returns to the base gradient.</p>
  </section>`
  const lookup = selector=>host.querySelector(selector)
  const panel = lookup('.paint-lab'), canvas = lookup('canvas')
  const surface = new CanvasSurface(canvas.getContext('2d'))
  const assets = sampleAssets()
  const paints = new CanvasPaint({assets}), model = new PaintModel()
  const bitmapTools = lookup('[data-bitmap]'), fit = lookup('[data-fit]'), repeat = lookup('[data-repeat]')
  const help = lookup('#paint-help'), gradientHelp = help.textContent
  const controller = new InteractionController()
  const kind = lookup('[data-kind]'), list = lookup('[data-stop]')
  const color = lookup('[type=color]'), position = lookup('[type=number]')
  const add = lookup('[data-add]'), remove = lookup('[data-remove]')
  const undo = lookup('[data-undo]'), redo = lookup('[data-redo]')
  const play = lookup('[data-play]'), reset = lookup('[data-reset]')
  const time = lookup('[type=range]'), clock = lookup('output')
  let pointer = null, gizmo, box, focus = 'stop'
  let pose, animation, seconds = 0

  function render() {
    const bitmap = model.bitmap
    const locked = controller.active || !!pose
    kind.disabled = locked
    undo.disabled = locked || !model.history.canUndo
    redo.disabled = locked || !model.history.canRedo
    kind.value = model.current.kind
    bitmapTools.hidden = !bitmap
    lookup('[data-stops]').hidden = lookup('.paint-time').hidden = !!bitmap
    if (bitmap) {
      gizmo = null
      canvas.style.cursor = locked ? 'grabbing' : 'grab'
      help.textContent = 'Drag to move the paint inside the frame. Use arrow keys for fine adjustments, Shift for larger steps and Escape to cancel.'
      fit.parentElement.hidden = bitmap.kind !== 'image'
      repeat.parentElement.hidden = bitmap.kind !== 'pattern'
      if (bitmap.kind === 'image') fit.value = bitmap.fit
      else repeat.value = bitmap.repeat
      for (const item of bitmapTools.querySelectorAll('button,select')) item.disabled = locked || !box
      if (!box) return
      const ctx = surface.beginFrame({a:1,b:0,c:0,d:1,tx:0,ty:0})
      const bounds = {...box,height:box.height+66}
      ctx.beginPath()
      ctx.roundRect(0,0,bounds.width,bounds.height,14)
      ctx.fillStyle = '#eeedf5'
      ctx.fill()
      const source = paints.resolve(ctx,bitmap,bounds)
      if (source) { ctx.fillStyle = source; ctx.fill() }
      return
    }
    if (help.textContent !== gradientHelp) { help.textContent = gradientHelp; canvas.style.cursor = '' }
    const paint = pose ? pose(seconds) : model.paint
    const stop = paint.getStop(model.selected)
    if (box) {
      gizmo = new GradientGizmo(paint,box,model.selected)
      const ctx = surface.beginFrame({a:1,b:0,c:0,d:1,tx:0,ty:0})
      draw(ctx,paints,paint,gizmo,document.activeElement===canvas ? focus : null)
    }
    position.value = Number((stop.offset*100).toFixed(2))
    clock.textContent = seconds.toFixed(2)+' s'
    time.value = seconds
    if (animation) return
    if (list.length !== paint.stops.length || paint.stops.some((s,i)=>list.options[i].value!==s.id))
      list.replaceChildren(...paint.stops.map((s,i)=>new Option('Stop '+(i+1),s.id)))
    list.value = stop.id
    color.value = stop.color.toHexString()
    for (const control of [list,color,position]) control.disabled = locked
    add.disabled = locked || !box
    remove.disabled = locked || paint.stops.length<=2
    play.disabled = time.disabled = controller.active
    reset.disabled = !pose
  }

  function pause() {
    cancelAnimationFrame(animation)
    animation = undefined
    play.textContent = 'Play'
  }
  function stopPreview() {
    pause()
    pose = undefined
    seconds = 0
    render()
  }
  play.onclick = ()=>{
    if (animation) { pause(); render(); return }
    pose ??= previewTrack(model.paint,model.selected)
    if (seconds === 4) seconds = 0
    const start = performance.now()-seconds*1000
    play.textContent = 'Pause'
    render()
    function tick(now) {
      seconds = Math.max(0,now-start)/1000 % 4
      render()
      animation = requestAnimationFrame(tick)
    }
    animation = requestAnimationFrame(tick)
  }
  reset.onclick = stopPreview
  time.oninput = ()=>{
    pause()
    seconds = time.valueAsNumber
    pose = seconds ? previewTrack(model.paint,model.selected) : undefined
    render()
  }
  const point = e=>{
    const rect = canvas.getBoundingClientRect()
    return new Point(e.clientX-rect.left,e.clientY-rect.top)
  }
  const query = p=>gizmo.hitTest({point:p,tolerance:15,zoom:1})
  function begin(hit,p) {
    focus = hit.type === 'add' ? 'stop' : hit.type
    controller.begin(paintDrag(model,gizmo,hit,p))
    render()
  }
  function finish(cancel) {
    const id = pointer
    pointer = null
    if (cancel) controller.cancel()
    else controller.commit()
    if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    render()
  }
  canvas.onfocus = canvas.onblur = ()=>{ if (!animation) render() }
  canvas.onpointerdown = e=>{
    if (!box || controller.active || pose || e.button !== 0 || !e.isPrimary) return
    const p = point(e), hit = model.bitmap ? null : query(p)
    if (!hit && !model.bitmap) return
    canvas.focus({preventScroll:true})
    pointer = e.pointerId
    canvas.setPointerCapture(pointer)
    if (model.bitmap) { controller.begin(bitmapDrag(model,p)); render() }
    else begin(hit,p)
  }
  canvas.onpointermove = e=>{
    if ((!gizmo && !controller.active) || pose) return
    const p = point(e)
    if (!controller.active) {
      const hit = query(p)
      canvas.style.cursor = !hit ? 'default' : hit.type==='add' ? 'copy' : 'grab'
    } else if (e.pointerId === pointer) { controller.update(p); render() }
  }
  canvas.onpointerup = e=>{
    if (e.pointerId !== pointer) return
    controller.update(point(e))
    finish(false)
  }
  canvas.onpointercancel = canvas.onlostpointercapture = e=>{
    if (e.pointerId === pointer) finish(true)
  }
  function cancel() {
    if (controller.active) finish(true)
    if (pose) stopPreview()
  }
  window.addEventListener('blur',cancel)
  function adjust(matrix) {
    const x = box.width/2, y = (box.height+66)/2
    model.transform(Matrix.translation(x,y).multiply(matrix).translate(-x,-y))
    render()
  }
  lookup('[data-rotate]').onclick = ()=>adjust(Matrix.rotation(Math.PI/12))
  lookup('[data-smaller]').onclick = ()=>adjust(Matrix.scale(.8,.8))
  lookup('[data-larger]').onclick = ()=>adjust(Matrix.scale(1.25,1.25))
  lookup('[data-restore]').onclick = ()=>{
    model.change(()=>{model.bitmap = model.bitmap.with({transform:new Matrix()})})
    render()
  }
  fit.onchange = ()=>{model.change(()=>{model.bitmap = model.bitmap.with({fit:fit.value})}); render()}
  repeat.onchange = ()=>{model.change(()=>{model.bitmap = model.bitmap.with({repeat:repeat.value})}); render()}
  kind.onchange = ()=>{model.switchTo(kind.value); focus = 'stop'; render()}
  list.onchange = ()=>{model.selected = list.value; focus = 'stop'; render()}
  color.onchange = ()=>{model.update({color:color.value}); render()}
  position.onchange = ()=>{
    if (Number.isFinite(position.valueAsNumber)) model.update({offset:clamp(position.valueAsNumber/100)})
    render()
  }
  add.onclick = ()=>{
    const offsets = [0,...model.paint.orderedStops().map(s=>s.offset),1]
    let length = -1, middle = 0
    for (let i=1;i<offsets.length;i++) {
      const gap = offsets[i]-offsets[i-1]
      if (gap>length) { length = gap; middle = offsets[i]-gap/2 }
    }
    const p = new Point(18+middle*gizmo.width,gizmo.y)
    begin({type:'add',position:p},p)
    finish(false)
  }
  remove.onclick = ()=>{model.remove(); render()}
  undo.onclick = ()=>{model.history.undo(); render()}
  redo.onclick = ()=>{model.history.redo(); render()}
  panel.onkeydown = e=>{
    if (e.key==='Escape') {
      if (e.target===position) position.value = model.stop.offset*100
      cancel()
      return
    }
    if (controller.active || pose || e.target===position || e.target===color) return
    const key = e.key.toLowerCase()
    if ((e.ctrlKey || e.metaKey) && key==='z') {
      e.preventDefault()
      if (e.shiftKey) model.history.redo()
      else model.history.undo()
      render()
      return
    }
    if (e.target!==canvas || !box || e.metaKey || e.ctrlKey || e.altKey) return
    if (!model.bitmap && ['a','b','s'].includes(key)) {
      focus = {a:'origin',b:'extent',s:'stop'}[key]
      render()
      return
    }
    if (!model.bitmap && key==='delete' && focus==='stop') { model.remove(); render(); return }
    const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
    if (!delta) return
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    if (model.bitmap) model.transform(Matrix.translation(delta[0]*step,delta[1]*step))
    else if (focus==='stop') model.update({offset:clamp(model.stop.offset+(delta[0]-delta[1])*step/100)})
    else {
      const p = gizmo.handles.find(h=>h.type===focus).position
      model.change(()=>{ model.paint = gizmo.move(model.paint,focus,p.add(new Point(...delta).multiply(step))) })
    }
    render()
  }
  render()
  const stopAssets = assets.watch(render)
  const stopSize = observeSurface(canvas,size=>{
    if (controller.active) finish(true)
    surface.resize(size,{css:false})
    box = {x:0,y:0,width:size.width,height:size.height-66}
    if (box.width<=60 || box.height<=60) { box = null; gizmo = null }
    render()
  })
  return ()=>{
    canvas.onfocus = canvas.onblur = null
    stopSize()
    stopAssets()
    window.removeEventListener('blur',cancel)
    cancel()
    assets.dispose()
    panel.remove()
  }
}
