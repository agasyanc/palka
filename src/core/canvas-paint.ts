import type { Asset } from 'palka/assets'
import { Registry, type ClassKey } from 'palka/registry'
import {
  Paint, SolidPaint, ImagePaint, PatternPaint, LinearGradient, RadialGradient, ConicGradient,
  paintTransform, type GradientStop, type PaintBounds
} from 'palka/paint'

export type CanvasPaintContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type CanvasPaintSource = string | CanvasGradient | CanvasPattern

/** Custom adapters own their resources. Return null to skip an unsupported operation. */
export interface CanvasPaintRenderer<P extends Paint> {
  supports?(paint: P): boolean
  create(ctx: CanvasPaintContext, paint: P, bounds?: PaintBounds | null): CanvasPaintSource | null
}

class Solid implements CanvasPaintRenderer<SolidPaint> {
  private colors = new WeakMap<SolidPaint,string>()

  create(_ctx: CanvasPaintContext, paint: SolidPaint): string {
    let css = this.colors.get(paint)
    if (!css) {
      css = paint.color.toRgbaString()
      this.colors.set(paint,css)
    }
    return css
  }
}

type Ramp = LinearGradient | RadialGradient | ConicGradient
interface Entry {
  bounds: PaintBounds | null
  source: CanvasGradient | string
  previous?: Entry
}

const stopColors = new WeakMap<GradientStop,string>()
function css(stop: GradientStop): string {
  let value = stopColors.get(stop)
  if (!value) {
    value = stop.color.toRgbaString()
    stopColors.set(stop,value)
  }
  return value
}

function build(ctx: CanvasPaintContext, paint: Ramp, box: PaintBounds | null): CanvasGradient | string {
  const m = paintTransform(paint,box)
  const stops = paint.orderedStops()
  const last = () => css(stops[stops.length-1])
  let gradient: CanvasGradient
  if (paint instanceof LinearGradient) {
    const a = m.transformPoint(paint.start), b = m.transformPoint(paint.end)
    if (a.x === b.x && a.y === b.y) return last()
    gradient = ctx.createLinearGradient(a.x,a.y,b.x,b.y)
  } else {
    const center = m.transformPoint(paint.center)
    const t = paint.transform
    if (paint instanceof RadialGradient) {
      const radius = paint.radius * Math.hypot(t.a,t.b) * (box ? Math.min(box.width,box.height) : 1)
      if (!radius) return last()
      const focal = m.transformPoint(paint.focal)
      gradient = ctx.createRadialGradient(focal.x,focal.y,0,center.x,center.y,radius)
    } else {
      const rotation = Math.atan2(t.b,t.a)
      if (t.determinant < 0) {
        gradient = ctx.createConicGradient(rotation-paint.angle,center.x,center.y)
        for (let i=stops.length-1;i>=0;i--) gradient.addColorStop(1-stops[i].offset,css(stops[i]))
        return gradient
      }
      gradient = ctx.createConicGradient(rotation+paint.angle,center.x,center.y)
    }
  }
  for (const stop of stops) gradient.addColorStop(stop.offset,css(stop))
  return gradient
}

class Gradients implements CanvasPaintRenderer<Ramp> {
  private contexts = new WeakMap<CanvasPaintContext,WeakMap<Ramp,Entry>>()

  // The native circular primitives cannot encode a paint-only shear or ellipse.
  supports(paint: Ramp): boolean {
    return paint instanceof LinearGradient || paint.transform.similarityScale !== null
  }

  create(ctx: CanvasPaintContext, paint: Ramp, bounds?: PaintBounds | null): CanvasGradient | string {
    const box = paint.space === 'bounds' ? bounds ?? null : null
    let cache = this.contexts.get(ctx)
    if (!cache) this.contexts.set(ctx,cache = new WeakMap())
    const entry = cache.get(paint)
    for (let hit = entry; hit; hit = hit.previous) {
      if (sameBounds(hit.bounds,box)) return hit.source
    }
    const source = build(ctx,paint,box)
    // Keep at most two sizes per paint. Alternating shapes can share a style.
    const next: Entry = entry?.previous ?? {bounds:null,source}
    if (entry) entry.previous = undefined
    next.previous = entry
    next.bounds = copyBounds(box)
    next.source = source
    cache.set(paint,next)
    return source
  }
}

export type CanvasImageAsset = HTMLImageElement | HTMLCanvasElement | OffscreenCanvas | ImageBitmap

export interface CanvasPaintOptions {
  readonly assets?: { get(id: string): Asset<CanvasImageAsset> | undefined }
}

type BitmapPaint = ImagePaint | PatternPaint
interface Tile {
  bounds: PaintBounds | null
  pattern: CanvasPattern
}

/** A snapshot changes on touch/replacement. A shared mutable CanvasPattern must never be repositioned. */
class Bitmaps implements CanvasPaintRenderer<BitmapPaint> {
  private contexts = new WeakMap<CanvasPaintContext,WeakMap<Asset<CanvasImageAsset>,WeakMap<BitmapPaint,Tile>>>()

  constructor(private assets: NonNullable<CanvasPaintOptions['assets']>) {}

  create(ctx: CanvasPaintContext, paint: BitmapPaint, bounds?: PaintBounds | null): CanvasPattern | null {
    const asset = this.assets.get(paint.asset)
    if (asset?.state !== 'ready') return null
    const image = asset.value
    if ('complete' in image && !image.complete) return null
    const width = 'naturalWidth' in image ? image.naturalWidth : image.width
    const height = 'naturalHeight' in image ? image.naturalHeight : image.height
    if (!width || !height) return null
    const box = paint.space === 'bounds' ? bounds ?? null : null
    if (paint.space === 'bounds' && !box) throw new RangeError('Missing paint bounds')
    let cache = this.contexts.get(ctx)
    if (!cache) this.contexts.set(ctx,cache = new WeakMap())
    let tiles = cache.get(asset)
    if (!tiles) cache.set(asset,tiles = new WeakMap())
    const hit = tiles.get(paint)
    if (hit && sameBounds(hit.bounds,box)) return hit.pattern
    const m = paint.matrix({width,height},box)
    if (!m.isInvertible) return null
    const pattern = ctx.createPattern(image,paint instanceof ImagePaint ? 'no-repeat' : paint.repeat)
    if (!pattern) return null
    pattern.setTransform({a:m.a,b:m.b,c:m.c,d:m.d,e:m.tx,f:m.ty})
    tiles.set(paint,{bounds:copyBounds(box),pattern})
    return pattern
  }
}

function sameBounds(a: PaintBounds | null,b: PaintBounds | null): boolean {
  return a === b || !!(a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
}

function copyBounds(box: PaintBounds | null): PaintBounds | null {
  return box && {x:box.x,y:box.y,width:box.width,height:box.height}
}

/** Per-renderer registry. Treat resolved native gradients as borrowed, read-only values. */
export class CanvasPaint {
  private registry = new Registry<CanvasPaintRenderer<Paint>,Paint>()

  constructor({assets}: CanvasPaintOptions = {}) {
    if (assets) {
      const bitmaps = new Bitmaps(assets)
      this.registry.registerDefault(ImagePaint,bitmaps)
      this.registry.registerDefault(PatternPaint,bitmaps)
    }
    this.registry.registerDefault(SolidPaint,new Solid())
    const gradients = new Gradients()
    this.registry.registerDefault(LinearGradient,gradients)
    this.registry.registerDefault(RadialGradient,gradients)
    this.registry.registerDefault(ConicGradient,gradients)
  }

  register<P extends Paint>(type: ClassKey<P>, renderer: CanvasPaintRenderer<P>): () => void {
    return this.registry.register(type,renderer)
  }

  private adapter(paint: Paint): CanvasPaintRenderer<Paint> | undefined {
    const renderer = this.registry.resolve(paint)
    return renderer?.supports?.(paint) === false ? undefined : renderer
  }

  supports(paint: Paint): boolean { return !!this.adapter(paint) }

  resolve(ctx: CanvasPaintContext, paint: Paint, bounds?: PaintBounds | null): CanvasPaintSource | null {
    return this.adapter(paint)?.create(ctx,paint,bounds) ?? null
  }
}
