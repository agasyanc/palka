import { snapAngle } from 'palka/snapping'
import { Matrix, Point, SnapResolver, scaleFromDrag, snapDirection } from 'palka/geometry'
import { TransformGizmo, nearestHandle } from 'palka/gizmo'
import { Transaction } from 'palka/history'
import { TranslateInteraction } from 'palka/transform'

const magnets = box => [box.a,box.center,box.c]
const handles = frame => [...frame.corners,...frame.sides]
const gizmo = (box,zoom) => new TransformGizmo(box,{rotate:['ne'],rotateOffset:16/zoom,body:false})

// Resolve an affine basis into a rotation and an upper triangular matrix.
// The signed second scale retains reflections. Dropping shear would move vertices.
export function transformed(m) {
  const x = Math.hypot(m.a,m.b)
  if (!x) return {
    position:new Point(m.tx,m.ty),rotation:Math.atan2(-m.c,m.d),
    scale:new Point(0,Math.hypot(m.c,m.d)),shear:0
  }
  return {
    position:new Point(m.tx,m.ty),rotation:Math.atan2(m.b,m.a),
    scale:new Point(x,m.determinant/x),shear:(m.a*m.c+m.b*m.d)/x
  }
}

export function rotated(start,center,angle) {
  if (!angle) return start
  return {...start,position:start.position.rotate(angle,center),rotation:start.rotation+angle}
}

function rotation({nodes,box,input,zoom,history}) {
  const edit = new Transaction()
  const center = box.center
  const from = input.pointer.subtract(center)
  return new TranslateInteraction({
    start:input.pointer,screenDistance:d=>d.length()*zoom,
    begin:()=>edit.begin(nodes),
    apply(delta,e) {
      const to = from.add(delta)
      if (to.is_zero) return
      const angle = Math.atan2(from.cross(to),from.dot(to))
      const turn = e.shift ? snapAngle(angle,Math.PI/12) : angle
      for (const node of nodes) node.applySnapshot(rotated(edit.initialSnapshot(node),center,turn))
    },
    commit:()=>edit.commit(history),
    cancel:()=>edit.cancel()
  })
}

export function frameGrip(box, pointer, zoom) {
  if (!box) return null
  const frame = gizmo(box,zoom)
  return nearestHandle([...handles(frame),...frame.rotations],pointer,6/zoom)
}

export function paintFrame(ctx,box,zoom,guides,rect,hover) {
  if (!box) return
  const frame = gizmo(box,zoom)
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
  const {corner,position} = frame.rotations[0]
  ctx.beginPath()
  ctx.moveTo(corner.x,corner.y)
  ctx.lineTo(position.x,position.y)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(position.x,position.y,5/zoom,0,Math.PI*2)
  ctx.fillStyle = hover === 'rotate' ? '#164ed7' : 'white'
  ctx.fill()
  ctx.stroke()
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
  if (grip?.type === 'rotate') return rotation({nodes,box,input,zoom,history})
  const original = grip && new Map(nodes.map(node=>[node,node.localMatrix]))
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
      let stretch
      if (grip) {
        const pivot = grip.pivot
        const scale = scaleFromDrag({bounds:box,pivot,delta,centered:alt,uniform:shift && grip.type === 'corner'})
        const f = scale.factor
        if (shift && grip.type === 'side') {
          if (!pivot.x) f.x = Math.abs(f.y)
          else f.y = Math.abs(f.x)
        }
        // Keep the inverse available for subsequent hit tests and vertex edits.
        for (const k of ['x','y']) if (Math.abs(f[k]) < 0.001) f[k] = f[k]<0 ? -0.001 : 0.001
        const {origin} = scale
        if (f.x!==1 || f.y!==1)
          stretch = Matrix.translation(origin.x,origin.y).scale(f.x,f.y).translate(-origin.x,-origin.y)
      }
      for (const node of targets) {
        const start = edit.initialSnapshot(node)
        if (!grip) node.applySnapshot({...start,position:start.position.add(delta)})
        else node.applySnapshot(stretch ? transformed(stretch.multiply(original.get(node))) : start)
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
