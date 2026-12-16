import { Point, snapDirection } from 'palka/geometry'
import { nearestHandle } from 'palka/gizmo'
import { Selection, MarqueeInteraction } from 'palka/selection'
import { MoveTool } from 'palka/tools'
import { TranslateInteraction } from 'palka/transform'
import { vertexEdit } from '../vertex-edit.js'
import { Contour } from './pen.js'

function controls(node) {
  const handles = [], anchors = []
  for (let i=0; i<node.path.size; i++) {
    const v = node.path.vertex(i)
    const anchor = node.local_to_world(v.position)
    anchors.push({id:v.id,part:'anchor',position:anchor})
    for (const part of ['incoming','outgoing']) {
      if (!node.path.closed && (part === 'incoming' ? i === 0 : i === node.path.size-1)) continue
      if (v[part] && !v[part].is_zero) {
        handles.push({id:v.id,part,anchor,position:node.local_to_world(v.position.add(v[part]))})
      }
    }
  }
  return [...anchors,...handles]
}

export function nodesExtension({selection,view,history,pick}) {
  const move = new MoveTool()
  const vertices = new Selection()
  let owner, focus
  function reset() { vertices.clear(); focus = owner = null }
  function current() {
    const node = selection.items.length === 1 ? selection.items[0] : null
    if (owner !== node) reset()
    if (!(node instanceof Contour)) return null
    owner = node
    return node
  }
  function translation(node,hit,input,threshold) {
    const path = node.path
    const ids = hit.part === 'anchor' ? vertices.items : [hit.id]
    const targets = ids.map(id => path.vertex(path.indexOf(id)))
    const apply = changes => { path.apply(changes); node.fire('update') }
    const edit = vertexEdit(targets,hit.part,apply,(forward,back) =>
      history.record({execute:() => apply(forward),undo:() => apply(back)}))
    const local = node.world_to_local(input.pointer)
    return new TranslateInteraction({
      ...edit, start:input.pointer, threshold, screenDistance:d => d.length()*view.zoom,
      apply(delta,e) {
        const d = e.shift && hit.part === 'anchor' ? snapDirection(delta,Math.PI/4) : delta
        edit.apply(node.world_to_local(input.pointer.add(d)).subtract(local),e)
      }
    })
  }
  function begin(node,hit,input,threshold=3) {
    const prior = focus
    focus = hit
    move.pointerdown(input,{
      selection:{selection:vertices,target:hit.id,preserveGroup:hit.part === 'anchor',
        mode:input.shift && hit.part === 'anchor' ? 'toggle' : 'replace'},
      create:() => translation(node,hit,input,threshold)
    })
    return prior
  }
  function controlAt(pointer) {
    const node = current()
    return node && nearestHandle(controls(node),pointer,7/view.zoom)
  }
  let previous
  return {
    name:'nodes',shortcut:'n',cursor:'default',controlAt,
    hint:'Choose a path. Drag a square vertex or a round handle. Shift constrains, Alt frees a handle or keeps handles fixed. [ and ] cycle controls. Arrows nudge.',
    pointerdown(input) {
      const node = current()
      const hit = controlAt(input.pointer)
      if (hit) previous = begin(node,hit,input)
      else {
        const target = pick(input,view.zoom)
        if (node && (target === node || !(target instanceof Contour))) {
          previous = focus
          focus = null
          const anchors = controls(node).filter(c => c.part === 'anchor')
          move.pointerdown(input,{create:() => new MarqueeInteraction({
            start:input.pointer,selection:vertices,threshold:3,screenDistance:d => d.length()*view.zoom,
            mode:e => e.alt ? 'subtract' : e.shift ? 'add' : 'replace',
            hitTest:rect => anchors.filter(c => rect.contains(c.position)).map(c => c.id)
          })})
          if (!input.shift && !input.alt) vertices.clear()
        } else {
          reset()
          if (target instanceof Contour) selection.select(target)
          else selection.clear()
        }
      }
    },
    pointerdrag:input => move.pointerdrag(input),
    pointerup(input) {
      const marquee = move.current instanceof MarqueeInteraction
      move.pointerup(input)
      if (marquee && vertices.items.length) focus = {id:vertices.items[0],part:'anchor'}
      if (focus && !vertices.isSelected(focus.id)) focus = null
    },
    cancel() {
      if (!move.cancel()) return false
      focus = previous
      return true
    },
    deactivate({temporary}) { move.cancel(); if (!temporary) reset() },
    keydown(e) {
      const node = current()
      if (!node) return false
      if (e.key === '[' || e.key === ']') {
        const list = controls(node)
        const i = list.findIndex(h => h.id === focus?.id && h.part === focus.part)
        const next = e.key === ']' ? i+1 : i<0 ? -1 : i-1
        focus = list[(next+list.length)%list.length]
        vertices.select(focus.id,e.shiftKey)
        return true
      }
      if (!e.key.startsWith('Arrow')) return false
      if (!focus) return true
      const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[e.key]
      const pointer = node.local_to_world(node.path.vertex(node.path.indexOf(focus.id)).position)
      begin(node,focus,{pointer},0)
      move.pointerup({pointer:pointer.add(new Point(...delta).multiply(e.shiftKey ? 10 : 1)),alt:e.altKey})
      return true
    },
    renderOverlay(ctx,{zoom,pointer}) {
      const node = current()
      if (!node) return
      const list = controls(node)
      const hover = pointer && nearestHandle(list,pointer,7/zoom)
      const rect = move.current?.rect
      if (rect) {
        ctx.fillStyle = '#3566f31a'
        ctx.fillRect(...rect.to_xywh)
        ctx.strokeRect(...rect.to_xywh)
      }
      ctx.strokeStyle = '#164ed7'
      ctx.lineWidth = 1.5/zoom
      ctx.beginPath()
      for (const {position,anchor} of list) if (anchor) {
        ctx.moveTo(anchor.x,anchor.y)
        ctx.lineTo(position.x,position.y)
      }
      ctx.stroke()
      for (const {id,part,position:{x,y}} of list) {
        const anchor = part === 'anchor'
        const active = anchor ? vertices.isSelected(id) : focus?.id === id && focus.part === part
        ctx.fillStyle = active ? '#164ed7' : anchor ? 'white' : '#ffba37'
        ctx.beginPath()
        const r = (hover?.id === id && hover.part === part ? 6 : 4)/zoom
        if (anchor) ctx.rect(x-r,y-r,2*r,2*r)
        else ctx.arc(x,y,r,0,Math.PI*2)
        ctx.fill()
        ctx.stroke()
      }
    }
  }
}
