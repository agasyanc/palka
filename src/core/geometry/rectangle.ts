import Point from './point.js';
import Line from './line.js';
import type Matrix from './matrix.js';

export default class Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
  // Shared by every empty bbox, so frozen: mutating it would change them all.
  public static readonly ZERO: Rectangle = Object.freeze(new Rectangle(0, 0, 0, 0));

  constructor(x: number, y: number, width: number, height: number) {
    this.x = Math.min(x, x + width)
    this.y = Math.min(y, y + height)
    this.width = Math.abs(width)
    this.height = Math.abs(height)
  }
  copy(): Rectangle {
    return new Rectangle(this.x, this.y, this.width, this.height);
  }

  toString(): string {
    return `Rectangle(${this.x}, ${this.y}, ${this.width}, ${this.height})`;
  }
  get to_xywh(): [x: number, y: number, w: number, h: number] {
    return [this.x, this.y, this.width, this.height]
  }
  expand(rect: Rectangle): Rectangle {
    const x = Math.min(this.x, rect.x);
    const y = Math.min(this.y, rect.y);
    const w = Math.max(this.right, rect.right) - x;
    const h = Math.max(this.bottom, rect.bottom) - y;
    return new Rectangle(x, y, w, h)
  }

  expanded(margin: number): Rectangle {
    return new Rectangle(
      this.x - margin,
      this.y - margin,
      this.width + 2 * margin,
      this.height + 2 * margin
    );
  }

  get position(): Point {
    return new Point(this.x, this.y);
  }
  translate(position: Point): Rectangle {
    return new Rectangle(this.x + position.x, this.y + position.y, this.width, this.height)
  }
  transform(matrix: Matrix): Rectangle {
    const a = matrix.transformPoint(this.a)
    const b = matrix.transformPoint(this.b)
    const c = matrix.transformPoint(this.c)
    const d = matrix.transformPoint(this.d)
    const minX = Math.min(a.x, b.x, c.x, d.x)
    const maxX = Math.max(a.x, b.x, c.x, d.x)
    const minY = Math.min(a.y, b.y, c.y, d.y)
    const maxY = Math.max(a.y, b.y, c.y, d.y)
    return new Rectangle(minX, minY, maxX - minX, maxY - minY)
  }
  scale(scale: Point): Rectangle {
    return new Rectangle(
      this.x * scale.x,
      this.y * scale.y,
      this.width * scale.x,
      this.height * scale.y)
  }
  get half_size(): Point {
    return new Point(this.width / 2, this.height / 2);
  }
  position_at_magnet(magnet: Point = new Point(0, 0)): Point {
    return this.center.add(this.half_size.multiply(magnet))
  }
  contains(point: Point, margin: number = 0): boolean {
    return point.x > this.left - margin && point.x < this.right + margin && point.y > this.top - margin && point.y < this.bottom + margin
  }
  intersects(rect: Rectangle): boolean {
    return this.left < rect.right && this.right > rect.left && this.top < rect.bottom && this.bottom > rect.top;
  }
  get is_zero(): boolean {
    return this.width == 0 && this.height == 0;
  }
  get left(): number {
    return this.x;
  }
  get right(): number {
    return this.x + this.width;
  }
  get top(): number {
    return this.y;
  }
  get bottom(): number {
    return this.y + this.height;
  }

  get a(): Point {
    return new Point(this.x, this.y);
  }
  get b(): Point {
    return new Point(this.x + this.width, this.y);
  }
  get c(): Point {
    return new Point(this.x + this.width, this.y + this.height);
  }
  get d(): Point {
    return new Point(this.x, this.y + this.height);
  }
  get a_b(): Line {
    return new Line(this.a, this.b);
  }
  get b_c(): Line {
    return new Line(this.b, this.c);
  }
  get c_d(): Line {
    return new Line(this.c, this.d);
  }
  get d_a(): Line {
    return new Line(this.d, this.a);
  }
  get size(): Point {
    return new Point(this.width, this.height);
  }

  get center(): Point {
    return new Point(this.x + this.width / 2, this.y + this.height / 2);
  }
}
