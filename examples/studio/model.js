import { Point, Rectangle, snapDirection } from 'palka/geometry'
import { Scene, SceneNode, HitTester } from 'palka/scene'
import { History, Transaction } from 'palka/history'
import { Selection, MarqueeInteraction } from 'palka/selection'
import { MoveTool, ShapeTool } from 'palka/tools'
import { transform } from './transform.js'

export const colors = {
  Ink: '#252644', Violet: '#7154db', Coral: '#ef5943', Gold: '#ffba37',
  Mint: '#47bea8', Paper: '#fffbef'
}

// Signed extents preserve the direction of a line in every quadrant.
export class Figure extends SceneNode {
  constructor(kind, color, x, y, w, h) {
    super()
    this.kind = kind
    this.color = color
    this.position = new Point(x,y)
    this.w = w
    this.h = h
  }
  get bbox() {
    const box = new Rectangle(0,0,this.w,this.h)
    return this.kind === 'line' ? box.expanded(2) : box
  }
  clone() {
    const copy = new Figure(this.kind,this.color,0,0,this.w,this.h)
    copy.applySnapshot(this.captureSnapshot())
    return copy
  }
  captureSnapshot() { return { position:this.position.copy(), scale:this.scale.copy(), color:this.color } }
  applySnapshot({position,color,scale=this.scale}) {
    this.scale = scale.copy()
    this.position = position.copy()
    this.color = color
    this.transformChanged()
  }
}

class FigureHit extends HitTester {
  test({pointer, zoom}, figure) {
    const {x,y} = figure.world_to_local(pointer)
    const {w,h,kind} = figure
    if (kind === 'line') {
      const t = Math.max(0,Math.min(1,(x*w+y*h)/(w*w+h*h || 1)))
      return Math.hypot(x-w*t,y-h*t) <= 2 + 5/(zoom*Math.max(Math.abs(figure.scale.x),Math.abs(figure.scale.y))) ? figure : null
    }
    if (kind === 'ellipse') return Math.hypot(2*x/w-1,2*y/h-1) <= 1 ? figure : null
    return figure.bbox.contains(new Point(x,y)) ? figure : null
  }
}

export function cameraArtwork() {
  const { Ink, Violet, Coral, Gold, Mint, Paper } = colors
  const items = []
  const rect = (...args) => items.push(new Figure('rectangle', ...args))
  const dot = (color,x,y,r) => items.push(new Figure('ellipse',color,x-r,y-r,2*r,2*r))
  const ray = (...args) => items.push(new Figure('line',Ink,...args))
  rect(Ink,-142,-96,48,20)
  rect(Coral,-135,-104,34,10)
  rect(Ink,-54,-120,108,38)
  rect(Paper,-41,-110,82,18)
  rect(Ink,-170,-88,340,190)
  rect(Paper,-163,-81,326,176)
  rect(Violet,-163,-38,326,116)
  for (const [i,c] of [Coral,Gold,Mint].entries()) rect(c,-133+i*12,-38,12,116)
  rect(Ink,96,-71,50,24)
  rect(Mint,102,-65,38,12)
  dot(Coral,-117,-59,11)
  dot(Ink,12,9,83)
  dot(Paper,12,9,76)
  dot(Ink,12,9,65)
  dot(Mint,12,9,49)
  dot(Ink,12,9,36)
  dot(Paper,31,-13,15)
  dot(Paper,-10,28,6)
  ray(175,-100,24,-24)
  ray(188,-77,36,-5)
  ray(151,-116,6,-32)
  return items
}

export function studioModel(initial = cameraArtwork()) {
  const scene = new Scene(new SceneNode('root'))
  const selection = new Selection()
  const history = new History()
  const move = new MoveTool()
  scene.hitTesters.register(Figure,new FigureHit())
  for (const figure of initial) scene.add(figure)
  const items = () => scene.root.children
  const selected = () => selection.items
  const guides = {}
  function insertion(nodes) {
    const before = selected()
    return {
      nodes,
      execute() { for (const node of nodes) scene.add(node); selection.select(nodes) },
      undo() { for (const node of nodes) scene.remove(node); selection.select(before) }
    }
  }
  function add(figure) { history.execute(insertion([figure])) }
  const ordered = () => items().filter(node => selection.isSelected(node))
  let clipboard = [], offset = 0
  function copy() {
    if (!selected().length) return
    clipboard = ordered().map(node => node.clone())
    offset = 0
  }
  function duplicate(nodes = ordered(), distance = 16) {
    if (!nodes.length) return
    const clones = nodes.map(node => {
      const clone = node.clone()
      clone.translate(new Point(distance,distance))
      return clone
    })
    history.execute(insertion(clones))
  }
  function paste() { duplicate(clipboard,16 * ++offset) }
  function copyDrag() {
    const command = insertion(ordered().map(node => node.clone()))
    command.execute()
    return command
  }
  function remove() {
    if (!selected().length) return
    const before = selected()
    const slots = items().map((node,i) => [node,i]).filter(([node]) => selection.isSelected(node))
    history.execute({
      execute() { selection.clear(); for (const node of before) scene.remove(node) },
      undo() {
        for (const [node,i] of slots) scene.root.insertAt(i,node)
        selection.select(before)
      }
    })
  }
  function change(fn) {
    const nodes = selected()
    if (nodes.length) new Transaction().run(history,nodes,() => nodes.forEach(fn))
  }
  function pick(input,zoom) {
    scene.root.updateWorldMatrix()
    return scene.findChild(scene.root,node =>
      scene.hitTesters.resolve(node)?.test({pointer:input.pointer,zoom},node) ?? null)
  }
  function press(input, zoom, grip = null) {
    if (grip) scene.root.updateWorldMatrix()
    const target = grip ? null : pick(input,zoom)
    const screenDistance = d => d.length()*zoom
    if (!target && !grip) {
      move.pointerdown(input,{create: () => new MarqueeInteraction({
        start:input.pointer, selection, screenDistance, threshold:3,
        hitTest: rect => items().filter(item => rect.intersects(item.world_bbox))
      })})
      if (!input.shift) selection.clear()
      return
    }
    move.pointerdown(input,{
      selection:grip ? undefined : { selection,target,preserveGroup:true,mode:input.shift ? 'toggle' : 'replace' },
      create() {
        return transform({
          nodes:selected(), others:items().filter(n => !selection.isSelected(n)),
          box:selection.world_bbox, grip,input,zoom,history,guides,
          copy:input.alt && !grip ? copyDrag : null
        })
      }
    })
  }
  return {scene,selection,history,move,press,pick,add,remove,change,guides,copy,paste,duplicate}
}

export function drawingTools(color) {
  const shapes = ['rectangle','ellipse'].map(kind => new ShapeTool(kind,box =>
    new Figure(kind,color(),box.x,box.y,Math.max(1,box.width),Math.max(1,box.height))))
  // A line has ordered endpoints. ShapeTool normalizes bounds, so retain the signed delta here.
  const line = new ShapeTool('line',box =>
    new Figure('line',color(),box.x,box.center.y,box.width,0))
  return [...shapes,line]
}

export function preview(tool, input) {
  if (tool.name !== 'line' || !tool.dragging) return tool.preview
  const delta = input.pointer.subtract(tool.start)
  const d = input.shift ? snapDirection(delta,Math.PI/4) : delta
  const a = input.alt ? tool.start.subtract(d) : tool.start
  const b = tool.start.add(d)
  return new Figure('line',tool.preview.color,a.x,a.y,b.x-a.x,b.y-a.y)
}
