import Point from './point.js';
import Rectangle from './rectangle.js';

export interface MatrixData { a: number; b: number; c: number; d: number; tx: number; ty: number; }

export default class Matrix {
  constructor(
    public a = 1,
    public b = 0,
    public c = 0,
    public d = 1,
    public tx = 0,
    public ty = 0
  ) { }

  static from(value: MatrixData): Matrix {
    const m = new Matrix(value.a, value.b, value.c, value.d, value.tx, value.ty);
    if (!m.isFinite || !m.isInvertible) throw new Error('Invalid component transform matrix.');
    return m;
  }
  toJSON(): MatrixData { return { a: this.a, b: this.b, c: this.c, d: this.d, tx: this.tx, ty: this.ty }; }
  get isFinite(): boolean { return [this.a, this.b, this.c, this.d, this.tx, this.ty].every(Number.isFinite); }
  get isInvertible(): boolean {
    const norm = Math.max(Math.abs(this.a), Math.abs(this.b), Math.abs(this.c), Math.abs(this.d));
    return this.isFinite && norm > 0 && Math.abs(this.determinant) > 1e-12 * norm * norm;
  }
  equals(m: Matrix): boolean { return this.a === m.a && this.b === m.b && this.c === m.c && this.d === m.d && this.tx === m.tx && this.ty === m.ty; }
  get similarityScale(): number | null {
    const x = Math.hypot(this.a, this.b), y = Math.hypot(this.c, this.d);
    return Math.abs(x - y) <= 1e-9 * Math.max(1, x, y) && Math.abs(this.a * this.c + this.b * this.d) <= 1e-9 * Math.max(1, x * y) ? x : null;
  }

  static translation(x: number, y: number): Matrix {
    return new Matrix(1, 0, 0, 1, x, y);
  }

  static scale(x: number, y: number): Matrix {
    return new Matrix(x, 0, 0, y, 0, 0);
  }

  static rotation(angle: number): Matrix {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return new Matrix(cos, sin, -sin, cos, 0, 0);
  }

  multiply(m: MatrixData): Matrix {
    return new Matrix(
      this.a * m.a + this.c * m.b,
      this.b * m.a + this.d * m.b,
      this.a * m.c + this.c * m.d,
      this.b * m.c + this.d * m.d,
      this.a * m.tx + this.c * m.ty + this.tx,
      this.b * m.tx + this.d * m.ty + this.ty
    );
  }

  rotate(angle: number): Matrix {
    return this.multiply(Matrix.rotation(angle));
  }

  scale(x: number, y: number): Matrix {
    return this.multiply(Matrix.scale(x, y));
  }

  clone(): Matrix {
    return new Matrix(this.a, this.b, this.c, this.d, this.tx, this.ty);
  }

  get determinant(): number {
    return this.a * this.d - this.b * this.c;
  }

  translate(x: number, y: number): Matrix {
    return this.multiply(Matrix.translation(x, y));
  }

  transformPoint(p: Pick<Point, 'x' | 'y'>): Point {
    return new Point(
      p.x * this.a + p.y * this.c + this.tx,
      p.x * this.b + p.y * this.d + this.ty
    );
  }

  transformRectangle(rect: Rectangle): Rectangle {
    const points = [rect.a, rect.b, rect.c, rect.d].map(point => this.transformPoint(point));
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return new Rectangle(
      left,
      top,
      Math.max(...xs) - left,
      Math.max(...ys) - top
    );
  }

  inverted(): Matrix {
    const det = this.a * this.d - this.b * this.c;
    if (det === 0) throw new Error("Matrix not invertible");
    const a = this.d / det;
    const b = -this.b / det;
    const c = -this.c / det;
    const d = this.a / det;
    const tx = -(a * this.tx + c * this.ty);
    const ty = -(b * this.tx + d * this.ty);
    return new Matrix(a, b, c, d, tx, ty);
  }

  skewX(angleInDegrees: number): Matrix {
    const rad = angleInDegrees * Math.PI / 180;
    return this.multiply(new Matrix(1, 0, Math.tan(rad), 1, 0, 0));
  }

  skewY(angleInDegrees: number): Matrix {
    const rad = angleInDegrees * Math.PI / 180;
    return this.multiply(new Matrix(1, Math.tan(rad), 0, 1, 0, 0));
  }

  is_identity(): boolean {
    return (
      this.a === 1 &&
      this.b === 0 &&
      this.c === 0 &&
      this.d === 1 &&
      this.tx === 0 &&
      this.ty === 0
    );
  }
}
