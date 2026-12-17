import { Paint, SolidPaint, Gradient } from 'palka/paint'
import { Path } from 'palka/path'
import { Appearance, Fill, Stroke, Style } from 'palka/appearance'
import { Shape, RectGeometry, EllipseGeometry, LineGeometry } from 'palka/shapes'
import { Point, snapDirection } from 'palka/geometry'
import { Scene, SceneNode, HitTester } from 'palka/scene'
import { History, Transaction, snapshotsEqual } from 'palka/history'
import { Selection, MarqueeInteraction } from 'palka/selection'
import { MoveTool, ShapeTool } from 'palka/tools'
import { transform, transformed, rotated } from './transform.js'

export const colors = {
  Ink: '#252644', Violet: '#7154db', Coral: '#ef5943', Gold: '#ffba37',
  Mint: '#47bea8', Paper: '#fffbef'
}

function closed(geometry) {
  return geometry instanceof Path ? geometry.closed : !(geometry instanceof LineGeometry)
}

function stroke(paint,width=4,id='edge') {
  return new Stroke({id,paint,width,cap:'round',join:'round'})
}

function plain(geometry,paint) {
  const items = []
  if (closed(geometry)) items.push(new Fill({id:'body',paint}))
  if (geometry instanceof Path || geometry instanceof LineGeometry) items.push(stroke(paint))
  return new Appearance(items)
}

function layered(appearance) {
  const paint = appearance.items[0]?.paint ?? colors.Ink
  const items = appearance.get('body') ? [
    new Fill({id:'body',paint}),
    new Fill({id:'wash',paint:colors.Paper,opacity:.32})
  ] : []
  const next = new Appearance([...items,stroke(colors.Ink,8,'outline'),stroke(paint,4)])
  return snapshotsEqual(appearance,next) ? appearance : next
}

function tint(appearance,paint) {
  let next = appearance
  for (const id of ['body','edge']) {
    if (appearance.get(id)) next = next.update(id,{paint})
  }
  return next
}

export function visible(item) {
  if (!item.visible || !item.opacity || !(item instanceof Fill || (item instanceof Stroke && item.width > 0))) return false
  const paint = item.paint
  return paint instanceof SolidPaint ? paint.color.alpha > 0 :
    !(paint instanceof Gradient) || paint.stops.some(stop => stop.color.alpha > 0)
}

// T · R · [sx shear; 0 sy]. A rotated child of a stretched parent can inherit shear.
class StudioNode extends SceneNode {
  shear = 0
  updateLocalMatrix() {
    super.updateLocalMatrix()
    if (this.shear) {
      this.localMatrix.c += Math.cos(this.rotation)*this.shear
      this.localMatrix.d += Math.sin(this.rotation)*this.shear
    }
  }
  captureSnapshot() {
    return {position:this.position.copy(),scale:this.scale.copy(),rotation:this.rotation,shear:this.shear}
  }
  applySnapshot({position,scale=this.scale,rotation=this.rotation,shear=this.shear}) {
    this.position = position.copy()
    this.scale = scale.copy()
    this.rotation = rotation
    this.shear = shear
    this.transformChanged()
  }
}

function union(children,key) {
  let box = null
  for (const child of children) {
    const next = child[key]
    if (next) box = box ? box.expand(next) : next
  }
  return box
}

export class Group extends StudioNode {
  kind = 'group'
  get world_bbox() { return this.cachedWorldBounds ??= union(this.children,'world_bbox') }
  get world_visual_bbox() { return this.cachedVisualBounds ??= union(this.children,'world_visual_bbox') }
  parentChanged() {
    for (const child of this.children) child.parentChanged()
  }
  clone() {
    const copy = new Group()
    copy.applySnapshot(this.captureSnapshot())
    for (const child of this.children) copy.add(child.clone(),true)
    return copy
  }
}

export function figures(nodes) {
  const result = []
  function visit(node) {
    if (node instanceof Group) node.children.forEach(visit)
    else result.push(node)
  }
  nodes.forEach(visit)
  return result
}

export class Figure extends StudioNode {
  constructor(geometry,source,x=0,y=0,id) {
    super(id)
    this.shape = new Shape(geometry,typeof source === 'string' || source instanceof Paint ? plain(geometry,source) : source)
    this.position = new Point(x,y)
  }
  get geometry() { return this.shape.geometry }
  get appearance() { return this.shape.appearance }
  get color() {
    const paint = this.appearance.items[0]?.paint
    return paint instanceof SolidPaint ? paint.color.toHexString() : undefined
  }
  get path() { return this.geometry instanceof Path ? this.geometry : null }
  get kind() { return this.path ? 'path' : this.geometry.kind }
  get bbox() { return this.geometry.bounds }
  get strokeWidth() {
    let width = 0
    for (const item of this.appearance) {
      if (item instanceof Stroke && visible(item)) width = Math.max(width,item.width)
    }
    return width
  }
  get visual_bbox() {
    const width = this.strokeWidth
    return width ? this.bbox?.expanded(width/2) ?? null : this.bbox
  }
  parentChanged() { this.observeStyle() }
  observeStyle() {
    this.stopStyle?.()
    let owner = this.parent
    while (owner instanceof Group) owner = owner.parent
    this.stopStyle = owner && this.shape.style?.watch(() => this.fire('update'))
    this.invalidateBounds()
  }
  setShape(shape) {
    if (this.shape === shape) return
    const previous = this.shape.style
    this.shape = shape
    if (previous !== shape.style) this.observeStyle()
    this.fire('update')
  }
  clone() {
    const path = this.path
    const geometry = path ? new Path({closed:path.closed,
      vertices:Array.from({length:path.size},(_,i) => path.vertex(i))}) : this.geometry
    const copy = new Figure(geometry,this.shape.source)
    copy.applySnapshot(this.captureSnapshot())
    return copy
  }
  captureSnapshot() {
    return {...super.captureSnapshot(),source:this.shape.source}
  }
  applySnapshot(snapshot) {
    const {source=this.shape.source} = snapshot
    if (source !== this.shape.source) this.setShape(new Shape(this.geometry,source))
    super.applySnapshot(snapshot)
  }
}

class FigureHit extends HitTester {
  constructor(paintHit) { super(); this.paintHit = paintHit }
  test({pointer, zoom}, figure) {
    const local = figure.world_to_local(pointer)
    const {x,y} = local
    const g = figure.geometry
    const m = figure.worldMatrix
    const tolerance = 5/(zoom*Math.max(Math.hypot(m.a,m.b),Math.hypot(m.c,m.d)))
    if (this.paintHit) return this.paintHit(figure,local,tolerance) ? figure : null
    if (figure.path || !figure.appearance.items.some(visible)) return null
    if (g instanceof LineGeometry) {
      const {dx,dy} = g
      const t = Math.max(0,Math.min(1,(x*dx+y*dy)/(dx*dx+dy*dy || 1)))
      return Math.hypot(x-dx*t,y-dy*t) <= figure.strokeWidth/2 + tolerance ? figure : null
    }
    if (g instanceof EllipseGeometry) return Math.hypot(2*x/g.width-1,2*y/g.height-1) <= 1 ? figure : null
    return figure.bbox.contains(local) ? figure : null
  }
}

export function cameraArtwork() {
  const { Ink, Violet, Coral, Gold, Mint, Paper } = colors
  const items = []
  const rect = (color,x,y,w,h) => items.push(new Figure(new RectGeometry(w,h),color,x,y))
  const dot = (color,x,y,r) => items.push(new Figure(new EllipseGeometry(2*r,2*r),color,x-r,y-r))
  const ray = (x,y,dx,dy) => items.push(new Figure(new LineGeometry(dx,dy),Ink,x,y))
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
  const reflection = new Style(new Appearance([new Fill({id:'body',paint:Paper})]),'reflection')
  dot(reflection,31,-13,15)
  dot(reflection,-10,28,6)
  ray(175,-100,24,-24)
  ray(188,-77,36,-5)
  ray(151,-116,6,-32)
  return items
}

export function studioModel(initial = cameraArtwork(), paintHit) {
  const scene = new Scene(new SceneNode('root'))
  const selection = new Selection()
  const history = new History()
  const move = new MoveTool()
  scene.hitTesters.register(Figure,new FigureHit(paintHit))
  for (const figure of initial) scene.add(figure)
  const items = () => scene.root.children
  const selected = () => selection.items
  const guides = {}
  function insertion(nodes,resources) {
    const before = selected()
    return {
      nodes,
      execute() {
        resources?.execute()
        for (const node of nodes) scene.add(node)
        selection.select(nodes)
      },
      undo() {
        for (const node of nodes) scene.remove(node)
        selection.select(before)
        resources?.undo()
      }
    }
  }
  function insert(nodes,resources) { history.execute(insertion(nodes,resources)) }
  function add(figure) { insert([figure]) }
  const ordered = () => items().filter(node => selection.isSelected(node))
  function selectedSlots() {
    const slots = []
    items().forEach((node,index)=>{
      if (selection.isSelected(node)) slots.push({node,index})
    })
    return slots
  }
  function hierarchyChange(execute,undo) {
    history.execute({execute:()=>scene.batch(execute),undo:()=>scene.batch(undo)})
  }
  function group() {
    const slots = selectedSlots()
    if (slots.length < 2) return
    const before = selected()
    scene.root.updateWorldMatrix()
    const parent = new Group()
    parent.position = scene.root.world_to_local(selection.world_bbox.center)
    for (const slot of slots) slot.start = slot.node.captureSnapshot()
    // Gather at the topmost selected slot, keeping the children's paint order.
    const index = slots.at(-1).index - slots.length + 1
    hierarchyChange(()=>{
      for (const {node,start} of slots) {
        parent.add(node)
        node.applySnapshot({...start,position:start.position.subtract(parent.position)})
      }
      scene.root.insertAt(index,parent)
      selection.select(parent)
    },()=>{
      scene.remove(parent)
      for (const {node,index,start} of slots) {
        scene.root.insertAt(index,node)
        node.applySnapshot(start)
      }
      selection.select(before)
    })
  }
  function ungroup() {
    const slots = selectedSlots()
    const groups = slots.filter(({node})=>node instanceof Group)
    if (!groups.length) return
    scene.root.updateWorldMatrix()
    const before = selected()
    const after = slots.flatMap(({node})=>node instanceof Group ? node.children : [node])
    const changes = groups.map(({node:parent,index})=>({
      parent,index,
      children:parent.children.map(node=>({
        node,start:node.captureSnapshot(),end:transformed(parent.localMatrix.multiply(node.localMatrix))
      }))
    }))
    hierarchyChange(()=>{
      for (let i=changes.length-1;i>=0;i--) {
        const {parent,index,children} = changes[i]
        scene.remove(parent)
        children.forEach(({node,end},j)=>{
          scene.root.insertAt(index+j,node)
          node.applySnapshot(end)
        })
      }
      selection.select(after)
    },()=>{
      for (const {parent,index,children} of changes) {
        for (const {node,start} of children) {
          parent.add(node)
          node.applySnapshot(start)
        }
        scene.root.insertAt(index,parent)
      }
      selection.select(before)
    })
  }
  function rotate(angle) {
    if (!angle || !selected().length) return
    scene.root.updateWorldMatrix()
    const center = selection.world_bbox.center
    change(node=>node.applySnapshot(rotated(node.captureSnapshot(),center,angle)))
  }
  let clipboard = [], offset = 0
  function copy() {
    if (!selected().length) return
    clipboard = ordered().map(node => node.clone())
    offset = 0
    return clipboard
  }
  function duplicate(nodes = ordered(), distance = 16) {
    if (!nodes.length) return
    const clones = nodes.map(node => {
      const clone = node.clone()
      clone.translate(new Point(distance,distance))
      return clone
    })
    insert(clones)
  }
  function paste() { duplicate(clipboard,16 * ++offset) }
  function copyDrag() {
    const command = insertion(ordered().map(node => node.clone()))
    command.execute()
    return command
  }
  function convert() {
    const changes = selected().filter(node => node.geometry?.toPath).map(node =>
      ({node, before:node.geometry, after:node.geometry.toPath()}))
    if (!changes.length) return
    function apply(key) {
      for (const change of changes) {
        change.node.setShape(change.node.shape.withGeometry(change[key]))
      }
    }
    history.execute({ execute:() => apply('after'), undo:() => apply('before') })
  }
  function remove() {
    if (!selected().length) return
    const before = selected()
    const slots = selectedSlots()
    history.execute({
      execute() { selection.clear(); for (const node of before) scene.remove(node) },
      undo() {
        for (const {node,index} of slots) scene.root.insertAt(index,node)
        selection.select(before)
      }
    })
  }
  function change(fn,nodes=selected()) {
    if (nodes.length) new Transaction().run(history,nodes,() => nodes.forEach(fn))
  }
  function changeFigures(fn) { change(fn,figures(selected())) }
  function commonStyle(nodes=figures(selected())) {
    const style = nodes[0]?.shape.style
    return style && nodes.every(n => n.shape.style === style) ? style : null
  }
  function canLink(nodes=figures(selected())) {
    return nodes.length > 1 && !commonStyle(nodes) &&
      nodes.every(n => closed(n.geometry) === closed(nodes[0].geometry))
  }
  function link() {
    if (!canLink()) return
    const first = figures(selected())[0]
    const style = first.shape.style ?? new Style(first.appearance)
    changeFigures(node => node.setShape(node.shape.withStyle(style)))
  }
  function detach() { changeFigures(node => node.setShape(node.shape.detach())) }
  function editAppearance(edit,shared) {
    if (shared) {
      const style = commonStyle()
      if (style) new Transaction().run(history,[style],() => {
        style.appearance = edit(style.appearance)
      })
      return
    }
    const results = new Map()
    changeFigures(node => {
      const base = node.appearance
      if (!results.has(base)) results.set(base,edit(base))
      node.setShape(node.shape.withAppearance(results.get(base)))
    })
  }
  function recolor(paint,shared=false) { editAppearance(base => tint(base,paint),shared) }
  function layer(shared=false) { editAppearance(layered,shared) }
  function pick(input,zoom) {
    scene.root.updateWorldMatrix()
    const query = {pointer:input.pointer,zoom}
    function hit(node) {
      if (node instanceof Group) return scene.findChild(node,hit) ? node : null
      return scene.hitTesters.resolve(node)?.test(query,node) ?? null
    }
    return scene.findChild(scene.root,hit)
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
  return {scene,selection,history,move,press,pick,add,insert,remove,group,ungroup,rotate,convert,change,commonStyle,canLink,link,detach,recolor,layer,guides,copy,paste,duplicate}
}

export function drawingTools(color) {
  const shapes = [['rectangle',RectGeometry],['ellipse',EllipseGeometry]].map(([kind,Geometry]) =>
    new ShapeTool(kind,box => new Figure(new Geometry(Math.max(1,box.width),Math.max(1,box.height)),
      color(),box.x,box.y)))
  // A line has ordered endpoints. ShapeTool normalizes bounds, so retain the signed delta here.
  const line = new ShapeTool('line',box =>
    new Figure(new LineGeometry(box.width,0),color(),box.x,box.center.y))
  return [...shapes,line]
}

export function preview(tool, input) {
  if (tool.name !== 'line' || !tool.dragging) return tool.preview
  const delta = input.pointer.subtract(tool.start)
  const d = input.shift ? snapDirection(delta,Math.PI/4) : delta
  const a = input.alt ? tool.start.subtract(d) : tool.start
  const b = tool.start.add(d)
  return new Figure(new LineGeometry(b.x-a.x,b.y-a.y),tool.preview.shape.source,a.x,a.y)
}
