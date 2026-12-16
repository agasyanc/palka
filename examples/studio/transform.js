import { Point, SnapResolver, scaleFromDrag, snapDirection } from 'palka/geometry'
import { TransformGizmo, nearestHandle } from 'palka/gizmo'
import { Transaction } from 'palka/history'
import { TranslateInteraction } from 'palka/transform'

const magnets = box => [box.a,box.center,box.c]
const handles = frame => [...frame.corners,...frame.sides]

export function frameGrip(box, pointer, zoom) {
  if (!box) return null
  const frame = new TransformGizmo(box,{rotate:false,body:false})
  return nearestHandle(handles(frame),pointer,6/zoom)
}

export function paintFrame(ctx,box,zoom,guides,rect,hover) {
  if (!box) return
  const frame = new TransformGizmo(box,{rotate:false,body:false})
  ctx.save()
  ctx.lineWidth = 1.4/zoom
  ctx.strokeStyle = '#164ed7'
  ctx.strokeRect(...box.to_xywh)
  const r = 4/zoom
  for (const {axis,position:{x,y}} of handles(frame)) {
    ctx.fillStyle = hover === axis ? '#164ed7' : 'white'
    ctx.fillRect(x-r,y-r,2*r,2*r)
    ctx.strokeRect(x-r,y-r,2*r,2*r)
  }
  ctx.strokeStyle = '#cf206b'
  ctx.lineWidth = 1/zoom
  ctx.beginPath()
  if (guides.x) {
    const {x} = guides.x.target
    ctx.moveTo(x,rect.top)
    ctx.lineTo(x,rect.bottom)
  }
  if (guides.y) {
    const {y} = guides.y.target
    ctx.moveTo(rect.left,y)
    ctx.lineTo(rect.right,y)
  }
  ctx.stroke()
  ctx.restore()
}

// Targets and original bounds are captured once, even when the pointer changes modifiers.
export function transform({nodes,others,box,grip,input,zoom,history,guides,copy}) {
  const resolver = new SnapResolver()
  for (const node of others) for (const p of magnets(node.world_bbox)) resolver.addPoint(p)
  const sources = grip ? [grip.position] : magnets(box)
  const clear = () => { guides.x = guides.y = null }
  const edit = new Transaction()
  let targets = nodes, copies
  return new TranslateInteraction({
    start:input.pointer,screenDistance:d => d.length()*zoom,
    begin() { if (!copy) edit.begin(nodes) },
    beforeFirstApply() {
      if (!copy) return
      copies = copy()
      targets = copies.nodes
      edit.begin(targets)
    },
    constrain(d,e) { return !grip && e.shift ? snapDirection(d,Math.PI/4) : d },
    snap(d,e) {
      clear()
      if (d.is_zero || e.primary || e.ctrl || e.meta || e.shift) return d
      const result = resolver.snapDelta(sources,d,5/zoom)
      if (!grip || grip.pivot.x) guides.x = result.x
      if (!grip || grip.pivot.y) guides.y = result.y
      return result.delta
    },
    apply(delta,{shift,alt}) {
      let scale
      if (grip) {
        const pivot = grip.pivot
        scale = scaleFromDrag({bounds:box,pivot,delta,centered:alt,uniform:shift && grip.type === 'corner'})
        const f = scale.factor
        if (shift && grip.type === 'side') {
          if (!pivot.x) f.x = Math.abs(f.y)
          else f.y = Math.abs(f.x)
        }
        // Keep the inverse available for subsequent hit tests and vertex edits.
        for (const k of ['x','y']) if (Math.abs(f[k]) < 0.001) f[k] = f[k]<0 ? -0.001 : 0.001
      }
      for (const node of targets) {
        const start = edit.initialSnapshot(node)
        if (!scale) node.applySnapshot({...start,position:start.position.add(delta)})
        else {
          const {factor,origin} = scale
          const position = origin.add(start.position.subtract(origin).multiply(factor))
          node.applySnapshot({...start,position,scale:start.scale.multiply(factor)})
        }
      }
    },
    commit() {
      if (copies) history.record(copies)
      else if (!copy) edit.commit(history)
    },
    cancel() {
      if (copies) copies.undo()
      else if (!copy) edit.cancel()
    },
    dispose:clear
  })
}
