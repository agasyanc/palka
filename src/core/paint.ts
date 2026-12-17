import { Matrix, type MatrixData } from 'palka/geometry'
import { Color } from 'palka/color'

export type PaintInput = Paint | Color | string
export type PaintPoint = Readonly<{ x: number, y: number }>
export type PaintSpace = 'bounds' | 'local'

function color(value: Color | string): Readonly<Color> {
  if (typeof value === 'string') return Object.freeze(new Color(value))
  if (!(value instanceof Color)) throw new TypeError('Expected a color')
  const {r,g,b,alpha} = value
  if (![r,g,b,alpha].every(Number.isFinite)) throw new RangeError('Invalid color')
  return Object.isFrozen(value) ? value : Object.freeze(new Color(r,g,b,alpha))
}

function sameColor(a: Readonly<Color>, b: Readonly<Color>): boolean {
  return a === b || (a.r === b.r && a.g === b.g && a.b === b.b && a.alpha === b.alpha)
}

/** Custom paints freeze their own fields. Identity is the default equality contract. */
export abstract class Paint {
  abstract readonly kind: string

  static from(value: PaintInput): Paint {
    if (!(value instanceof Paint)) return new SolidPaint(value)
    if (!Object.isFrozen(value) || typeof value.kind !== 'string' || !value.kind.trim())
      throw new TypeError('Expected a frozen paint with a kind')
    return value
  }

  equals(other: Paint): boolean { return this === other }
}

export class SolidPaint extends Paint {
  readonly kind = 'solid'
  readonly color: Readonly<Color>

  constructor(value: Color | string) {
    super()
    this.color = color(value)
    Object.freeze(this)
  }

  equals(other: Paint): boolean {
    return other instanceof SolidPaint && sameColor(this.color,other.color)
  }
}

export interface GradientStopOptions {
  readonly id?: string
  readonly offset: number
  readonly color: Color | string
}

export class GradientStop {
  readonly id: string
  readonly offset: number
  readonly color: Readonly<Color>

  constructor(options: GradientStopOptions) {
    const {id = crypto.randomUUID(), offset} = options
    if (typeof id !== 'string' || !id.trim()) throw new TypeError('Invalid stop ID')
    if (!Number.isFinite(offset) || offset < 0 || offset > 1) throw new RangeError('Invalid stop offset')
    this.id = id
    this.offset = offset
    this.color = color(options.color)
    Object.freeze(this)
  }

  equals(other: GradientStop): boolean {
    return this === other || (this.id === other.id && this.offset === other.offset && sameColor(this.color,other.color))
  }

  with(patch: Partial<Omit<GradientStopOptions,'id'>>): GradientStop {
    checkPatch(patch,['offset','color'])
    const next = new GradientStop({...this,...patch})
    return this.equals(next) ? this : next
  }
}

function checkPatch(patch: object, fields: string[]): void {
  for (const key of Object.keys(patch)) {
    if (fields.indexOf(key) < 0 || Reflect.get(patch,key) == null) throw new TypeError('Invalid paint field: ' + key)
  }
}

function point(p: PaintPoint): PaintPoint {
  if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) throw new RangeError('Invalid paint point')
  return Object.freeze({x:p.x,y:p.y})
}

function samePoint(a: PaintPoint, b: PaintPoint): boolean { return a.x === b.x && a.y === b.y }

export interface PaintBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface PaintCoordinates {
  readonly space: PaintSpace
  readonly transform?: Readonly<MatrixData>
}

function checkBounds(bounds?: PaintBounds | null): asserts bounds is PaintBounds {
  if (!bounds || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y) ||
      !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height) ||
      bounds.width < 0 || bounds.height < 0) throw new RangeError('Expected finite local bounds')
}

/** Map paint control points to local coordinates, optionally onward to another space. */
export function paintTransform(paint: PaintCoordinates, bounds?: PaintBounds | null, localToTarget?: Matrix): Matrix {
  const t = paint.transform
  let m = t ? new Matrix(t.a,t.b,t.c,t.d,t.tx,t.ty) : new Matrix()
  if (paint.space === 'bounds') {
    checkBounds(bounds)
    m = m.multiply(new Matrix(bounds.width,0,0,bounds.height,bounds.x,bounds.y))
  } else if (paint.space !== 'local') throw new TypeError('Invalid paint space')
  if (localToTarget) m = localToTarget.multiply(m)
  if (!m.isFinite) throw new RangeError('Invalid paint matrix')
  return m
}

export interface GradientOptions {
  readonly transform?: Readonly<MatrixData>
  readonly stops: readonly (GradientStop | GradientStopOptions)[]
  readonly space?: PaintSpace
}

const identity = Object.freeze(new Matrix())

/** Preserve author order for ties, including after animated stops cross. */
export abstract class Gradient<G extends Gradient<G>> extends Paint {
  readonly stops: readonly GradientStop[]
  readonly space: PaintSpace

  readonly transform: Readonly<Matrix>

  protected constructor({stops,space = 'bounds',transform}: GradientOptions) {
    super()
    if (space !== 'bounds' && space !== 'local') throw new TypeError('Invalid paint space')
    if (!Array.isArray(stops) || stops.length < 2) throw new RangeError('Expected at least two stops')
    this.space = space
    this.transform = transform === undefined || transform === identity ? identity : Object.freeze(Matrix.from(transform))
    const ids = new Set<string>()
    this.stops = Object.freeze(Array.from(stops, value => {
      const stop = value instanceof GradientStop ? value : new GradientStop(value)
      if (ids.has(stop.id)) throw new Error('Duplicate stop ID: ' + stop.id)
      ids.add(stop.id)
      return stop
    }))
  }

  abstract with(patch: Partial<GradientOptions>): G

  protected sameStops(other: Gradient<G>): boolean {
    return this.space === other.space && this.transform.equals(other.transform) && this.stops.length === other.stops.length &&
      this.stops.every((stop,i) => stop.equals(other.stops[i]))
  }

  orderedStops(): readonly GradientStop[] {
    for (let i=1; i<this.stops.length; i++) {
      if (this.stops[i].offset < this.stops[i-1].offset)
        return Object.freeze([...this.stops].sort((a,b) => a.offset-b.offset))
    }
    return this.stops
  }

  getStop(id: string): GradientStop | undefined { return this.stops.find(s => s.id === id) }

  addStop(stop: GradientStop | GradientStopOptions): G { return this.with({stops:[...this.stops,stop]}) }

  updateStop(id: string, patch: Partial<Omit<GradientStopOptions,'id'>>): G {
    const old = this.getStop(id)
    if (!old) throw new RangeError('Unknown stop: ' + id)
    const next = old.with(patch)
    return this.with({stops:this.stops.map(s => s === old ? next : s)})
  }

  removeStop(id: string): G {
    if (!this.getStop(id)) throw new RangeError('Unknown stop: ' + id)
    return this.with({stops:this.stops.filter(s => s.id !== id)})
  }
}

export interface LinearGradientOptions extends GradientOptions {
  readonly start: PaintPoint
  readonly end: PaintPoint
}

export class LinearGradient extends Gradient<LinearGradient> {
  readonly kind = 'linear'
  readonly start: PaintPoint
  readonly end: PaintPoint

  constructor(options: LinearGradientOptions) {
    super(options)
    this.start = point(options.start)
    this.end = point(options.end)
    Object.freeze(this)
  }

  equals(other: Paint): boolean {
    return other instanceof LinearGradient && samePoint(this.start,other.start) &&
      samePoint(this.end,other.end) && this.sameStops(other)
  }

  with(patch: Partial<LinearGradientOptions>): LinearGradient {
    checkPatch(patch,['transform','space','stops','start','end'])
    const next = new LinearGradient({...this,...patch})
    return this.equals(next) ? this : next
  }
}

export interface RadialGradientOptions extends GradientOptions {
  readonly center: PaintPoint
  readonly radius: number
  readonly focal?: PaintPoint
}

export class RadialGradient extends Gradient<RadialGradient> {
  readonly kind = 'radial'
  readonly center: PaintPoint
  readonly radius: number
  readonly focal: PaintPoint

  constructor(options: RadialGradientOptions) {
    super(options)
    this.center = point(options.center)
    this.focal = options.focal === undefined ? this.center : point(options.focal)
    if (!Number.isFinite(options.radius) || options.radius < 0) throw new RangeError('Invalid radius')
    this.radius = options.radius
    Object.freeze(this)
  }

  equals(other: Paint): boolean {
    return other instanceof RadialGradient && samePoint(this.center,other.center) &&
      samePoint(this.focal,other.focal) && this.radius === other.radius && this.sameStops(other)
  }

  with(patch: Partial<RadialGradientOptions>): RadialGradient {
    checkPatch(patch,['transform','space','stops','center','radius','focal'])
    const focal = patch.center && samePoint(this.focal,this.center) ? patch.center : this.focal
    const next = new RadialGradient({...this,focal,...patch})
    return this.equals(next) ? this : next
  }
}

export interface ConicGradientOptions extends GradientOptions {
  readonly center: PaintPoint
  readonly angle?: number
}

export class ConicGradient extends Gradient<ConicGradient> {
  readonly kind = 'conic'
  readonly center: PaintPoint
  readonly angle: number

  constructor(options: ConicGradientOptions) {
    super(options)
    this.center = point(options.center)
    const {angle = 0} = options
    if (!Number.isFinite(angle)) throw new RangeError('Invalid angle')
    this.angle = angle
    Object.freeze(this)
  }

  equals(other: Paint): boolean {
    return other instanceof ConicGradient && samePoint(this.center,other.center) &&
      this.angle === other.angle && this.sameStops(other)
  }

  with(patch: Partial<ConicGradientOptions>): ConicGradient {
    checkPatch(patch,['transform','space','stops','center','angle'])
    const next = new ConicGradient({...this,...patch})
    return this.equals(next) ? this : next
  }
}

export type ImageFit = 'cover' | 'contain' | 'stretch' | 'none'
export type ImageSize = Readonly<{width: number, height: number}>
const middle = Object.freeze({x:.5,y:.5})

function checkFit(fit: ImageFit, position: PaintPoint): void {
  if (fit !== 'cover' && fit !== 'contain' && fit !== 'stretch' && fit !== 'none')
    throw new TypeError('Invalid image fit')
  if (!(Number.isFinite(position?.x) && Number.isFinite(position?.y) &&
      position.x >= 0 && position.x <= 1 && position.y >= 0 && position.y <= 1))
    throw new RangeError('Expected an alignment in [0,1]')
}

function checkSize(size: ImageSize): void {
  if (!Number.isFinite(size.width) || size.width <= 0 || !Number.isFinite(size.height) || size.height <= 0)
    throw new RangeError('Expected positive finite dimensions')
}

/** Map source pixels to a local destination. Clipping belongs to the drawing operation. */
export function imageFit(source: ImageSize, bounds: PaintBounds, fit: ImageFit = 'cover',
  position: PaintPoint = middle): Matrix {
  checkSize(source)
  checkFit(fit,position)
  checkBounds(bounds)
  let x = bounds.width/source.width, y = bounds.height/source.height
  if (fit === 'none') x = y = 1
  if (fit === 'cover') x = y = Math.max(x,y)
  if (fit === 'contain') x = y = Math.min(x,y)
  return new Matrix(x,0,0,y,bounds.x+(bounds.width-source.width*x)*position.x,
    bounds.y+(bounds.height-source.height*y)*position.y)
}

interface AssetPaintOptions {
  readonly asset: string
  readonly space?: PaintSpace
  readonly transform?: Readonly<MatrixData>
}

abstract class AssetPaint extends Paint {
  readonly asset: string
  readonly space: PaintSpace
  readonly transform: Readonly<Matrix>

  protected constructor({asset,space,transform}: AssetPaintOptions, fallback: PaintSpace) {
    super()
    if (typeof asset !== 'string' || !asset.trim()) throw new TypeError('Expected an asset ID')
    if (space !== undefined && space !== 'bounds' && space !== 'local') throw new TypeError('Invalid paint space')
    this.asset = asset
    this.space = space ?? fallback
    this.transform = transform === undefined || transform === identity ? identity : Object.freeze(Matrix.from(transform))
  }

  protected sameSource(other: AssetPaint): boolean {
    return this.asset === other.asset && this.space === other.space && this.transform.equals(other.transform)
  }
}

export interface ImagePaintOptions extends AssetPaintOptions {
  readonly fit?: ImageFit
  readonly position?: PaintPoint
}

export class ImagePaint extends AssetPaint {
  readonly kind = 'image'
  readonly fit: ImageFit
  readonly position: PaintPoint

  constructor(options: ImagePaintOptions) {
    super(options,'bounds')
    const {fit = 'cover',position = middle} = options
    checkFit(fit,position)
    this.fit = fit
    this.position = position === middle ? middle : point(position)
    Object.freeze(this)
  }

  matrix(source: ImageSize, bounds?: PaintBounds | null): Matrix {
    if (this.space === 'local') {
      checkSize(source)
      return this.transform.clone()
    }
    if (!bounds) throw new RangeError('Missing image bounds')
    return this.transform.multiply(imageFit(source,bounds,this.fit,this.position))
  }

  equals(other: Paint): boolean {
    return other instanceof ImagePaint && this.sameSource(other) && this.fit === other.fit &&
      samePoint(this.position,other.position)
  }

  with(patch: Partial<ImagePaintOptions>): ImagePaint {
    checkPatch(patch,['asset','space','transform','fit','position'])
    const next = new ImagePaint({...this,...patch})
    return this.equals(next) ? this : next
  }
}

export type PatternRepeat = 'repeat' | 'repeat-x' | 'repeat-y' | 'no-repeat'
export interface PatternPaintOptions extends AssetPaintOptions, ImageSize {
  readonly repeat?: PatternRepeat
}

export class PatternPaint extends AssetPaint {
  readonly kind = 'pattern'
  readonly width: number
  readonly height: number
  readonly repeat: PatternRepeat

  constructor(options: PatternPaintOptions) {
    super(options,'local')
    checkSize(options)
    const {repeat = 'repeat'} = options
    if (repeat !== 'repeat' && repeat !== 'repeat-x' && repeat !== 'repeat-y' && repeat !== 'no-repeat')
      throw new TypeError('Invalid pattern repeat')
    this.width = options.width
    this.height = options.height
    this.repeat = repeat
    Object.freeze(this)
  }

  matrix(source: ImageSize, bounds?: PaintBounds | null): Matrix {
    checkSize(source)
    return paintTransform(this,bounds).scale(this.width/source.width,this.height/source.height)
  }

  equals(other: Paint): boolean {
    return other instanceof PatternPaint && this.sameSource(other) && this.repeat === other.repeat &&
      this.width === other.width && this.height === other.height
  }

  with(patch: Partial<PatternPaintOptions>): PatternPaint {
    checkPatch(patch,['asset','space','transform','width','height','repeat'])
    const next = new PatternPaint({...this,...patch})
    return this.equals(next) ? this : next
  }
}

export type ShaderParameter = number | boolean | readonly number[] | Readonly<Color> | PaintPoint

export interface ShaderPaintOptions {
  readonly shader: string
  readonly version?: number
  readonly parameters?: Readonly<Record<string, ShaderParameter>>
  /** Named asset IDs. Resource resolution belongs to the adapter. */
  readonly inputs?: Readonly<Record<string, string>>
  readonly space?: PaintSpace
  readonly transform?: Readonly<MatrixData>
}

function shaderName(value: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Expected a non-empty shader ID or binding')
  return value
}

function parameter(value: ShaderParameter): ShaderParameter {
  if (typeof value === 'boolean' || Number.isFinite(value)) return value
  if (value instanceof Color) return color(value)
  if (Array.isArray(value) && value.length && Array.from(value).every(Number.isFinite))
    return Object.freeze([...value])
  if (value && typeof value === 'object' && 'x' in value && 'y' in value) return point(value)
  throw new TypeError('Expected a finite shader parameter')
}

function bindings<T>(values: Readonly<Record<string,T>>, copy: (value: T)=>T): Readonly<Record<string,T>> {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new TypeError('Expected named bindings')
  const result: Record<string,T> = Object.create(null)
  for (const key of Object.keys(values)) result[shaderName(key)] = copy(values[key])
  return Object.freeze(result)
}

function sameBindings(a: ShaderPaint['parameters'] | ShaderPaint['inputs'],
                      b: ShaderPaint['parameters'] | ShaderPaint['inputs']): boolean {
  if (a === b) return true
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => {
    const x = a[key], y = b[key]
    if (x === y) return true
    if (x instanceof Color && y instanceof Color) return sameColor(x,y)
    if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v,i)=>v===y[i])
    return typeof x === 'object' && typeof y === 'object' && 'x' in x && 'x' in y && samePoint(x,y)
  })
}

/** Immutable effect description. The application maps shader ID and version to trusted code. */
export class ShaderPaint extends Paint {
  readonly kind = 'shader'
  readonly shader: string
  readonly version: number
  readonly parameters: Readonly<Record<string, ShaderParameter>>
  readonly inputs: Readonly<Record<string, string>>
  readonly space: PaintSpace
  readonly transform: Readonly<Matrix>

  constructor({shader,version = 1,parameters = {},inputs = {},space = 'bounds',transform}: ShaderPaintOptions) {
    super()
    this.shader = shaderName(shader)
    if (!Number.isSafeInteger(version) || version < 1) throw new RangeError('Invalid shader version')
    if (space !== 'bounds' && space !== 'local') throw new TypeError('Invalid paint space')
    this.version = version
    this.parameters = bindings(parameters,parameter)
    this.inputs = bindings(inputs,shaderName)
    this.space = space
    this.transform = transform === undefined || transform === identity ? identity : Object.freeze(Matrix.from(transform))
    Object.freeze(this)
  }

  equals(other: Paint): boolean {
    return this === other || (other instanceof ShaderPaint && this.shader === other.shader &&
      this.version === other.version && this.space === other.space && this.transform.equals(other.transform) &&
      sameBindings(this.parameters,other.parameters) && sameBindings(this.inputs,other.inputs))
  }

  with(patch: Partial<ShaderPaintOptions>): ShaderPaint {
    checkPatch(patch,['shader','version','parameters','inputs','space','transform'])
    const next = new ShaderPaint({...this,...patch})
    return this.equals(next) ? this : next
  }

  withParameter(name: string, value: ShaderParameter): ShaderPaint {
    return this.with({parameters:{...this.parameters,[name]:value}})
  }
}
