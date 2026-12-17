// A deliberately small format for nested groups of vector figures.
import { Codec, Serializer, EncodeContext, DecodeContext, UnsupportedRecordError } from 'palka/serialization'
import { Appearance, Fill, Stroke, Style } from 'palka/appearance'
import { ImagePaint, PatternPaint, SolidPaint, Gradient, LinearGradient, RadialGradient, ConicGradient } from 'palka/paint'
import { Color } from 'palka/color'
import { Path } from 'palka/path'
import { Matrix, Point } from 'palka/geometry'
import { RectGeometry, EllipseGeometry, LineGeometry } from 'palka/shapes'
import { Figure, Group } from './model.js'

function numbers(values, size) {
  if (!Array.isArray(values) || values.length !== size || !values.every(Number.isFinite))
    throw new TypeError('Invalid numeric tuple')
  return values
}

function rgba({r,g,b,alpha}) { return [r,g,b,alpha] }
function readColor(value) { return new Color(...numbers(value,4)) }

class PaintCodec extends Codec {
  version = 1
  constructor(type,Model,fields) {
    super()
    this.type = type
    this.Model = Model
    this.fields = fields
  }
  encode(paint) {
    const {a,b,c,d,tx,ty} = paint.transform
    const data = {space:paint.space,transform:[a,b,c,d,tx,ty]}
    // Keep author order, even when animated stops cross or coincide.
    if (paint.stops) data.stops = paint.stops.map(({id,offset,color}) => ({id,offset,color:rgba(color)}))
    for (const field of this.fields) data[field] = paint[field]
    return data
  }
  decode(data) {
    if (data?.space === undefined) throw new TypeError('Invalid paint')
    const options = {space:data.space,transform:new Matrix(...numbers(data.transform,6))}
    if (this.Model.prototype instanceof Gradient) {
      if (!Array.isArray(data.stops)) throw new TypeError('Invalid gradient')
      options.stops = data.stops.map(({id,offset,color}) => {
        if (typeof id !== 'string') throw new TypeError('Missing stop ID')
        return {id,offset,color:readColor(color)}
      })
    }
    for (const field of this.fields) {
      if (data[field] === undefined) throw new TypeError('Missing ' + (options.stops ? 'gradient' : 'bitmap') + ' field: ' + field)
      options[field] = data[field]
    }
    return new this.Model(options)
  }
}

const paints = [
  new PaintCodec('studio.image',ImagePaint,['asset','fit','position']),
  new PaintCodec('studio.pattern',PatternPaint,['asset','width','height','repeat']),
  new PaintCodec('studio.linear',LinearGradient,['start','end']),
  new PaintCodec('studio.radial',RadialGradient,['center','focal','radius']),
  new PaintCodec('studio.conic',ConicGradient,['center','angle'])
]

function writeAppearance(appearance,context) {
  return appearance.items.map(item => {
    if (!(item instanceof Fill || item instanceof Stroke)) throw new TypeError('Unsupported appearance item')
    const {kind,id,visible,opacity,blendMode,paint} = item
    const common = {kind,id,visible,opacity,blendMode}
    if (paint instanceof SolidPaint) common.color = rgba(paint.color)
    else common.paint = context.encode(paint)
    if (item instanceof Fill) return {...common,rule:item.rule}
    const {width,cap,join,miterLimit,dash,dashOffset} = item
    return {...common,width,cap,join,miterLimit,dash,dashOffset}
  })
}

function readPaint(item,context) {
  if (('color' in item) === ('paint' in item)) throw new TypeError('Expected one paint source')
  if ('color' in item) return readColor(item.color)
  const codec = paints.find(codec => codec.type === item.paint?.type)
  if (!codec) {
    if (typeof item.paint?.type !== 'string' || !item.paint.type.trim()) throw new TypeError('Invalid paint')
    throw new UnsupportedRecordError('Unsupported paint: ' + item.paint.type,item.paint.type,item.paint.version)
  }
  return context.decode(item.paint,codec.Model)
}

function readAppearance(items,context) {
  if (!Array.isArray(items)) throw new TypeError('Invalid appearance')
  return new Appearance(items.map(item => {
    if (typeof item?.id !== 'string') throw new TypeError('Missing appearance ID')
    if (typeof item.kind !== 'string' || !item.kind.trim()) throw new TypeError('Invalid appearance kind')
    if (item.kind !== 'fill' && item.kind !== 'stroke')
      throw new UnsupportedRecordError('Unsupported appearance item: ' + item.kind,item.kind)
    const paint = readPaint(item,context)
    if (item.kind === 'fill') return new Fill({...item,paint})
    return new Stroke({...item,paint})
  }))
}

class StyleCodec extends Codec {
  type = 'studio.style'
  space = 'style'
  version = 1
  id(style) { return style.id }
  encode(style,context) { return writeAppearance(style.appearance,context) }
  decode(data,context) { return new Style(readAppearance(data,context),context.reference.id) }
}

// Vertex IDs belong to one contour. Handles are offsets in its local frame.
function writeHandle(point) {
  return point === null ? null : [point.x,point.y]
}

function readHandle(pair) {
  return pair === null ? null : new Point(...numbers(pair,2))
}

class PathCodec extends Codec {
  type = 'studio.path'
  version = 1
  encode(path) {
    const vertices = Array.from({length:path.size},(_,i) => {
      const {id,position,incoming,outgoing,mode} = path.vertex(i)
      return {id,position:[position.x,position.y],incoming:writeHandle(incoming),outgoing:writeHandle(outgoing),mode}
    })
    return {closed:path.closed,vertices}
  }
  decode(data) {
    if (typeof data?.closed !== 'boolean' || !Array.isArray(data.vertices))
      throw new TypeError('Invalid path')
    const vertices = data.vertices.map(({id,position,incoming,outgoing,mode}) => ({
      id,position:new Point(...numbers(position,2)),incoming:readHandle(incoming),outgoing:readHandle(outgoing),mode
    }))
    return new Path({closed:data.closed,vertices})
  }
}

const geometries = new Map([
  ['rectangle',RectGeometry], ['ellipse',EllipseGeometry], ['line',LineGeometry]
])

function writeGeometry(geometry,context) {
  if (geometry instanceof Path) return {kind:'path',path:context.encode(geometry)}
  const {kind} = geometry
  if (geometries.get(kind) !== geometry.constructor) throw new TypeError('Unsupported geometry')
  const size = kind === 'line' ? [geometry.dx,geometry.dy] : [geometry.width,geometry.height]
  return {kind,size}
}

function readGeometry(data,context) {
  if (data.kind === 'path') return context.decode(data.path,Path)
  const Geometry = geometries.get(data.kind)
  if (typeof data.kind !== 'string' || !data.kind.trim()) throw new TypeError('Invalid geometry')
  if (!Geometry) throw new UnsupportedRecordError('Unsupported geometry: ' + data.kind,data.kind)
  return new Geometry(...numbers(data.size,2))
}

function writeTransform({position,scale,rotation,shear}) {
  return numbers([position.x,position.y,scale.x,scale.y,rotation,shear],6)
}

function restoreTransform(node,transform) {
  const [x,y,sx,sy,rotation,shear] = numbers(transform,6)
  node.applySnapshot({position:new Point(x,y),scale:new Point(sx,sy),rotation,shear})
  return node
}

class NodeCodec extends Codec {
  space = 'node'
  id(node) {
    if (node.id === 'root') throw new TypeError('Reserved scene root ID')
    return node.id
  }
}

class FigureCodec extends NodeCodec {
  type = 'studio.figure'
  version = 1
  encode(figure,context) {
    const {geometry,shape} = figure
    const transform = writeTransform(figure)
    return {...writeGeometry(geometry,context),transform,...(shape.style ?
      {style:context.ref(shape.style)} : {appearance:writeAppearance(shape.appearance,context)})}
  }
  decode(data,context) {
    const geometry = readGeometry(data,context)
    if (('style' in data) === ('appearance' in data)) throw new TypeError('Expected one appearance source')
    const source = 'style' in data ? context.resolve(data.style,Style) : readAppearance(data.appearance,context)
    const figure = new Figure(geometry,source,0,0,context.reference.id)
    return restoreTransform(figure,data.transform)
  }
}

// A style can be shared. A scene node must occupy exactly one slot.
// Resolve the whole list first: a later group might claim an earlier root.
function readNodes(refs,context,onUnsupported) {
  if (!Array.isArray(refs)) throw new TypeError('Expected an ordered node list')
  const nodes = refs.map(ref => {
    if (ref?.space !== 'node') throw new TypeError('Expected a node reference')
    try {
      return context.resolve(ref)
    } catch (error) {
      if (!onUnsupported || !(error instanceof UnsupportedRecordError)) throw error
      onUnsupported(ref,error)
      return null
    }
  }).filter(Boolean)
  if (new Set(nodes).size !== nodes.length || nodes.some(node => node.parent))
    throw new TypeError('Repeated scene node')
  return nodes
}

class GroupCodec extends NodeCodec {
  type = 'studio.group'
  version = 1
  encode(group,context) {
    return {transform:writeTransform(group),children:group.children.map(node => context.ref(node))}
  }
  decode(data,context) {
    const group = restoreTransform(new Group(context.reference.id),data.transform)
    for (const child of readNodes(data.children,context)) group.add(child,true)
    return group
  }
}

const io = new Serializer()
for (const codec of paints) io.register(codec.Model,codec)
io.register(Path,new PathCodec())
io.register(Style,new StyleCodec())
io.register(Figure,new FigureCodec())
io.register(Group,new GroupCodec())

export function encodeFigures(nodes) {
  if (new Set(nodes).size !== nodes.length || nodes.some(node => node.parent instanceof Group))
    throw new TypeError('Expected distinct top-level nodes')
  const context = new EncodeContext(io)
  const roots = nodes.map(node => context.ref(node))
  return {roots,records:context.records}
}

export function decodeFigures({roots,records},onUnsupported) {
  return readNodes(roots,new DecodeContext(io,records),onUnsupported)
}
