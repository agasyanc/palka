import { Point, Rectangle, type PathSink, type PathSource } from 'palka/geometry'
import { Appearance, Style } from 'palka/appearance'
import { Path, type PathVertex } from 'palka/path'

/** Local geometry only. Conversion always creates an independent contour. */
export interface ShapeGeometry extends PathSource {
  readonly bounds: Rectangle
  toPath(createId?: () => string): Path
}

function dimensions(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0)
    throw new RangeError('Expected finite non-negative dimensions')
}

function contour(points: Point[], closed: boolean, createId?: () => string, tangents?: Point[]): Path {
  const vertices = points.map((position, i): PathVertex => ({
    id: createId ? createId() : 'v' + (i + 1), position,
    mode: tangents ? 'mirrored' : 'free',
    incoming: tangents ? tangents[i].multiply(-1) : null,
    outgoing: tangents ? tangents[i] : null
  }))
  return new Path({vertices, closed, createId})
}

export class RectGeometry implements ShapeGeometry {
  readonly kind = 'rectangle'
  constructor(readonly width: number, readonly height: number) {
    dimensions(width, height)
    Object.freeze(this)
  }

  get bounds(): Rectangle { return new Rectangle(0, 0, this.width, this.height) }

  writeTo(sink: PathSink): void {
    sink.moveTo(0, 0)
    sink.lineTo(this.width, 0)
    sink.lineTo(this.width, this.height)
    sink.lineTo(0, this.height)
    sink.closePath()
  }

  toPath(createId?: () => string): Path {
    const {a, b, c, d} = this.bounds
    return contour([a, b, c, d], true, createId)
  }
}

/** Signed displacement from the local origin. Bounds may start at a negative coordinate. */
export class LineGeometry implements ShapeGeometry {
  readonly kind = 'line'
  constructor(readonly dx: number, readonly dy: number) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new RangeError('Expected finite displacement')
    Object.freeze(this)
  }

  get bounds(): Rectangle { return new Rectangle(0, 0, this.dx, this.dy) }

  writeTo(sink: PathSink): void {
    sink.moveTo(0, 0)
    sink.lineTo(this.dx, this.dy)
  }

  toPath(createId?: () => string): Path {
    return contour([new Point(), new Point(this.dx, this.dy)], false, createId)
  }
}

const quarter = 4 * (Math.SQRT2 - 1) / 3

/** An ellipse inscribed in the local width × height box. */
export class EllipseGeometry implements ShapeGeometry {
  readonly kind = 'ellipse'
  constructor(readonly width: number, readonly height: number) {
    dimensions(width, height)
    Object.freeze(this)
  }

  get bounds(): Rectangle { return new Rectangle(0, 0, this.width, this.height) }

  writeTo(sink: PathSink): void {
    const x = this.width / 2, y = this.height / 2
    sink.moveTo(this.width, y)
    if (sink.ellipse) sink.ellipse(x, y, x, y, 0, 0, Math.PI * 2)
    else {
      const u = x * quarter, v = y * quarter
      sink.bezierCurveTo(this.width, y + v, x + u, this.height, x, this.height)
      sink.bezierCurveTo(x - u, this.height, 0, y + v, 0, y)
      sink.bezierCurveTo(0, y - v, x - u, 0, x, 0)
      sink.bezierCurveTo(x + u, 0, this.width, y - v, this.width, y)
    }
    sink.closePath()
  }

  /** Four cubic quarters with mirrored anchor-relative handles. */
  toPath(createId?: () => string): Path {
    const x = this.width / 2, y = this.height / 2
    const u = x * quarter, v = y * quarter
    return contour([
      new Point(this.width, y), new Point(x, this.height), new Point(0, y), new Point(x, 0)
    ], true, createId, [new Point(0, v), new Point(-u, 0), new Point(0, -v), new Point(u, 0)])
  }
}

/** An immutable pairing. Geometry may itself be editable, e.g. a Path. */
export class Shape<G> {
  constructor(readonly geometry: G, readonly source: Appearance | Style) {
    if (!(source instanceof Appearance || source instanceof Style))
      throw new TypeError('Expected an appearance or style')
    Object.freeze(this)
  }

  get style(): Style | null { return this.source instanceof Style ? this.source : null }
  get appearance(): Appearance { return this.source instanceof Style ? this.source.appearance : this.source }

  withGeometry<T>(geometry: T): Shape<T> { return new Shape(geometry, this.source) }

  withStyle(style: Style): Shape<G> {
    return style === this.source ? this : new Shape(this.geometry, style)
  }

  /** An unchanged local edit preserves a link. Use detach() to break it explicitly. */
  withAppearance(value: Appearance): Shape<G> {
    return value === this.appearance ? this : new Shape(this.geometry, value)
  }

  detach(): Shape<G> {
    return this.style ? new Shape(this.geometry, this.appearance) : this
  }
}
