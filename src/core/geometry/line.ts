import Point from './point.js';

export default class Line {
  a: Point;
  b: Point;
  constructor(a: Point, b: Point) {
    this.a = a.copy(); this.b = b.copy();
  }

  // Where the two infinite lines cross; null when they are parallel.
  intersection(line: Line): Point | null {
    const x1 = this.a.x, y1 = this.a.y,
      x2 = this.b.x, y2 = this.b.y,
      x3 = line.a.x, y3 = line.a.y,
      x4 = line.b.x, y4 = line.b.y;

    const d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);

    if (d === 0) return null;

    const nx = (x1 * y2 - y1 * x2) * (x3 - x4) - (x1 - x2) * (x3 * y4 - y3 * x4),
      ny = (x1 * y2 - y1 * x2) * (y3 - y4) - (y1 - y2) * (x3 * y4 - y3 * x4);

    return new Point(nx / d, ny / d);
  }

  distance(point: Point): number {
    return this.closest_point(point).distance(point);
  }

  closest_point(point: Point, strict: boolean = true): Point {
    const u = this.project_t(point);

    if (strict) {
      if (u < 0) return this.a.copy();
      if (u > 1) return this.b.copy();
    }

    return this.a.add(this.b.subtract(this.a).scale(u));
  }

  // 0 at a, 1 at b; 0 for a zero-length line.
  project_t(point: Point): number {
    const p = this.b.subtract(this.a);
    const norm = p.x * p.x + p.y * p.y;
    if (norm === 0) return 0;
    return ((point.x - this.a.x) * p.x + (point.y - this.a.y) * p.y) / norm;
  }

  // Where the two segments cross; null when they do not.
  strict_intersection(line: Line): Point | null {
    const p = this.intersection(line);
    if (!p) return null;
    return this.is_between(p) && line.is_between(p) ? p : null;
  }

  length(): number {
    return this.a.distance(this.b);
  }

  is_strict_intersect(line: Line): boolean {
    return this.strict_intersection(line) !== null;
  }

  // Inside the segment's bounding box; for a point on the line, that is on the segment.
  is_between(p: Point): boolean {
    const eps = 1e-5;
    return p.x >= Math.min(this.a.x, this.b.x) - eps && p.x <= Math.max(this.a.x, this.b.x) + eps &&
      p.y >= Math.min(this.a.y, this.b.y) - eps && p.y <= Math.max(this.a.y, this.b.y) + eps;
  }
}
