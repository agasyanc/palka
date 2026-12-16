import { Path, PenTool } from 'palka/path'
import { Point, Rectangle } from 'palka/geometry'
import { cubicPoint, cubicExtrema } from 'palka/bezier'
import { CanvasPathCache } from 'palka/canvas'
import { Figure } from './model.js'

export class Contour extends Figure {
  constructor(path,color) {
    super('path',color,0,0,0,0)
    this.path = path
  }
  clone() {
    const path = new Path({closed:this.path.closed,vertices:Array.from({length:this.path.size},(_,i) => this.path.vertex(i))})
    const copy = new Contour(path,this.color)
    copy.applySnapshot(this.captureSnapshot())
    return copy
  }
  get bbox() {
    const path = this.path
    if (this.version === path.geometryVersion) return this.bounds
    let box = null
    function include(p) {
      const r = new Rectangle(p.x,p.y,0,0)
      box = box ? box.expand(r) : r
    }
    for (let i=0; i<path.size; i++) {
      const a = path.vertex(i)
      include(a.position)
      if (!path.closed && i === path.size-1) break
      const b = path.vertex((i+1)%path.size)
      if (!a.outgoing && !b.incoming) continue
      const curve = {p0:a.position,p1:a.outgoing ? a.position.add(a.outgoing) : a.position,
        p2:b.incoming ? b.position.add(b.incoming) : b.position,p3:b.position}
      for (const t of cubicExtrema(curve)) include(cubicPoint(curve,t))
    }
    this.version = path.geometryVersion
    return this.bounds = box.expanded(2)
  }
}

function paint(ctx,path,color,closed) {
  ctx.strokeStyle = ctx.fillStyle = color
  ctx.lineWidth = 4
  ctx.lineCap = ctx.lineJoin = 'round'
  if (closed) ctx.fill(path)
  ctx.stroke(path)
}

export function penExtension({scene,pipeline,view,add,color}) {
  const cache = new CanvasPathCache(path => path.geometryVersion)
  const hit = document.createElement('canvas').getContext('2d')
  pipeline.registerDefault(Contour,{
    render({ctx},node) { paint(ctx,cache.get(node.path),node.color,node.path.closed) }
  })
  scene.hitTesters.register(Contour,{
    test({pointer,zoom},node) {
      const {x,y} = node.world_to_local(pointer)
      const curve = cache.get(node.path)
      hit.lineWidth = 4+10/(zoom*Math.max(Math.abs(node.scale.x),Math.abs(node.scale.y)))
      hit.lineCap = hit.lineJoin = 'round'
      return (node.path.closed && hit.isPointInPath(curve,x,y)) || hit.isPointInStroke(curve,x,y) ? node : null
    }
  })

  const pen = new PenTool()
  let path = new Path(), draft, closing, cursor, sequence = 0
  const screen = e => new Point(e.screenX,e.screenY)
  function reset() {
    pen.cancel()
    path = new Path()
    draft = cursor = null
  }
  function finish() {
    if (path.size >= 2) add(new Contour(path,color()))
    reset()
  }
  function down(e) {
    const first = path.size && path.vertex(0)
    closing = path.size >= 3 && e.pointer.distance(first.position)*view.zoom <= 9
    const last = path.size ? path.vertex(path.size-1) : null
    const target = closing ? {kind:'edit',vertex:first,close:true} : {
      kind:'insert', after:last?.id ?? null, id:String(++sequence),
      position:pen.place(e.pointer,last?.position,e.shift)
    }
    const vertex = pen.pointerdown(screen(e),target)
    draft = new Path({vertices:Array.from({length:path.size},(_,i) => path.vertex(i))})
    draft.apply([closing ? {kind:'close',closed:true} : {kind:'insert',vertex,after:target.after}])
    cursor = null
  }
  function drag(e) {
    const v = pen.pointerdrag(screen(e),e.pointer,e)
    if (v) draft.update(v.id,{incoming:v.incoming,outgoing:v.outgoing,mode:v.mode})
  }
  function up(e) {
    drag(e)
    path.apply(pen.pointerup())
    draft = null
    if (closing) finish()
  }
  return {
    name:'pen', shortcut:'p',
    hint:'Click for a corner or drag for a curve. Click the gold point to close. Enter finishes an open path. Backspace removes a point. Arrows position the cursor, A adds a point. Escape cancels.',
    pointerdown:down, pointerdrag:drag, pointerup:up,
    cancel() {
      if (pen.cancel()) { draft = null; return true }
      if (!path.size) return false
      reset()
      return true
    },
    deactivate({temporary}) { if (!temporary) reset() },
    keydown(e) {
      if (e.key === 'Enter') finish()
      else if (e.key === 'Backspace' && path.size) path.apply([{kind:'remove',id:path.vertex(path.size-1).id}])
      else if (e.key.startsWith('Arrow')) {
        const step = (e.shiftKey ? 40 : 10)/view.zoom
        cursor ??= path.size ? path.vertex(path.size-1).position.copy() : view.rect.center
        if (e.key === 'ArrowLeft') cursor.x -= step
        if (e.key === 'ArrowRight') cursor.x += step
        if (e.key === 'ArrowUp') cursor.y -= step
        if (e.key === 'ArrowDown') cursor.y += step
      } else if (e.key.toLowerCase() === 'a' && !e.ctrlKey && !e.metaKey) {
        const pointer = cursor ?? view.rect.center
        const pos = view.toScreen(pointer.x,pointer.y)
        const input = {pointer,screenX:pos.x,screenY:pos.y}
        down(input)
        up(input)
      } else return false
      return true
    },
    renderOverlay(ctx,{zoom}) {
      const shown = draft ?? path
      if (shown.size) paint(ctx,cache.get(shown),color(),shown.closed)
      ctx.strokeStyle = '#164ed7'
      ctx.lineWidth = 1.5/zoom
      function dot(p,r,fill) {
        ctx.beginPath()
        ctx.arc(p.x,p.y,r/zoom,0,Math.PI*2)
        ctx.fillStyle = fill
        ctx.fill()
        ctx.stroke()
      }
      for (let i=0; i<shown.size; i++) {
        const v = shown.vertex(i)
        if (pen.preview?.id === v.id) for (const d of [v.incoming,v.outgoing]) {
          if (!d) continue
          const p = v.position.add(d)
          ctx.beginPath()
          ctx.moveTo(v.position.x,v.position.y)
          ctx.lineTo(p.x,p.y)
          ctx.stroke()
          dot(p,3,'white')
        }
        dot(v.position,i ? 3 : 5,i ? 'white' : '#ffba37')
      }
      if (cursor) dot(cursor,5,'#164ed7')
    }
  }
}
