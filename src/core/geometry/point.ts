// A finite number or a numeric string; anything else becomes 0.
function coord(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : v
  return typeof n === "number" && Number.isFinite(n) ? n : 0
}

export default class Point {
  constructor(public x = 0, public y = 0) { }

  // --- Static --------------------------------------------------------------

  static zero(): Point { return new Point(0, 0) }

  // Accepts a Point, {x, y}, [x, y] or {0: x, 1: y}; bad input never throws.
  static from(obj: unknown): Point {
    if (obj instanceof Point) return obj.copy();
    if (!obj || typeof obj !== "object") return new Point(0, 0);
    const o = obj as Record<string | number, unknown>;
    return new Point(
      coord(o.x !== undefined ? o.x : o[0]),
      coord(o.y !== undefined ? o.y : o[1])
    );
  }
  static from_angle(angle: number, length: number = 1): Point {
    return new Point(
      Math.cos(angle) * length,
      Math.sin(angle) * length
    )
  }

  // --- Basic ---------------------------------------------------------------

  copy(): Point {
    return new Point(this.x, this.y)
  }

  equals(p: Point): boolean {
    return this.x === p.x && this.y === p.y
  }

  get is_zero(): boolean {
    return this.x === 0 && this.y === 0
  }

  add(p: Point): Point {
    return new Point(this.x + p.x, this.y + p.y)
  }

  subtract(p: Point): Point {
    return new Point(this.x - p.x, this.y - p.y)
  }

  multiply(v: number | Point): Point {
    if (typeof v === "number") return new Point(this.x * v, this.y * v)
    return new Point(this.x * v.x, this.y * v.y)
  }

  divide(v: number | Point): Point {
    const vx = typeof v === "number" ? v : v.x
    const vy = typeof v === "number" ? v : v.y
    return new Point(
      vx === 0 ? this.x : this.x / vx,
      vy === 0 ? this.y : this.y / vy
    )
  }

  // --- Geometry ------------------------------------------------------------

  length(): number {
    return Math.hypot(this.x, this.y)
  }

  distance(p: Point): number {
    return Math.hypot(this.x - p.x, this.y - p.y)
  }

  normalize(): Point {
    const len = this.length()
    if (len === 0) return new Point(0, 0)
    return new Point(this.x / len, this.y / len)
  }

  normal(): Point {
    return new Point(-this.y, this.x)
  }

  dot(p: Point): number {
    return this.x * p.x + this.y * p.y
  }

  cross(p: Point): number {
    return this.x * p.y - this.y * p.x
  }

  angle(p?: Point): number {
    if (p) {
      return Math.atan2(p.y - this.y, p.x - this.x);
    }
    return Math.atan2(this.y, this.x);
  }

  projectOn(axis: Point): Point {
    const n = axis.normalize();
    return n.multiply(this.dot(n));
  }

  // --- Transformations -----------------------------------------------------

  rotate(angle: number, origin: Point = Point.zero()): Point {
    const cx = this.x - origin.x
    const cy = this.y - origin.y
    const s = Math.sin(angle)
    const c = Math.cos(angle)
    return new Point(
      cx * c - cy * s + origin.x,
      cx * s + cy * c + origin.y
    )
  }

  scale(v: number | Point, origin: Point = Point.zero()): Point {
    const cx = this.x - origin.x
    const cy = this.y - origin.y
    if (typeof v === "number") {
      return new Point(cx * v + origin.x, cy * v + origin.y)
    }
    return new Point(cx * v.x + origin.x, cy * v.y + origin.y)
  }

  // --- Interpolation -------------------------------------------------------

  lerp(p: Point, t: number): Point {
    return new Point(
      this.x + (p.x - this.x) * t,
      this.y + (p.y - this.y) * t
    )
  }

  rotate_to(angle: number, origin: Point = Point.zero()): Point {
    const radius = this.distance(origin)
    return new Point(
      origin.x + radius * Math.cos(angle),
      origin.y + radius * Math.sin(angle)
    )
  }

  // --- Mutators ("bang") ---------------------------------------------------

  set(p: Point): void {
    this.x = p.x
    this.y = p.y
  }

  set_reflected_position(point: Point, origin: Point): void {
    const dx = origin.x - point.x
    const dy = origin.y - point.y
    this.x = origin.x + dx
    this.y = origin.y + dy
  }

  // --- Utils ---------------------------------------------------------------

  // Math.round rounds halves up (-2.5 → -2), like fontTools' otRound.
  rounded(decimals = 0): Point {
    const k = Math.pow(10, decimals)
    return new Point(
      Math.round(this.x * k) / k,
      Math.round(this.y * k) / k
    )
  }

  reflect_angle(): number {
    return Math.atan2(-this.y, -this.x)
  }

  toJSON() { return { x: this.x, y: this.y } }
  toString() { return `${this.x},${this.y}` }
  get to_xy(): [number, number] { return [this.x, this.y] }
}
