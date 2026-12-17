import { Point } from "palka/geometry";

export interface BezierSegment {
  p0: Point;
  p1: Point;
  p2: Point;
  p3: Point;
}

export function cubicPoint(b: BezierSegment, t: number): Point {
  const s = 1 - t;
  const b0 = s * s * s;
  const b1 = 3 * s * s * t;
  const b2 = 3 * s * t * t;
  const b3 = t * t * t;
  return new Point(
    b0 * b.p0.x + b1 * b.p1.x + b2 * b.p2.x + b3 * b.p3.x,
    b0 * b.p0.y + b1 * b.p1.y + b2 * b.p2.y + b3 * b.p3.y
  );
}

export function cubicDerivative(b: BezierSegment, t: number): Point {
  const s = 1 - t;
  const d0 = 3 * s * s;
  const d1 = 6 * s * t;
  const d2 = 3 * t * t;
  return new Point(
    d0 * (b.p1.x - b.p0.x) + d1 * (b.p2.x - b.p1.x) + d2 * (b.p3.x - b.p2.x),
    d0 * (b.p1.y - b.p0.y) + d1 * (b.p2.y - b.p1.y) + d2 * (b.p3.y - b.p2.y)
  );
}

/** Forward unit direction. At an endpoint use the first nonzero chord into the curve. */
export function cubicTangent(b: BezierSegment, t: number): Point | null {
  if (!Number.isFinite(t)) throw new RangeError('Expected finite cubic parameter');
  const { p0, p1, p2, p3 } = b;
  let direction = cubicDerivative(b, t);
  if (t === 0 || t === 1) {
    if (!direction.x && !direction.y) direction = t === 0 ? p2.subtract(p0) : p3.subtract(p1);
    if (!direction.x && !direction.y) direction = p3.subtract(p0);
  } else {
    // Test cancellation relative to the terms being summed. A fixed world
    // tolerance would incorrectly discard small curves or short handles.
    const s = 1 - t;
    const a = Math.max(Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
    const b1 = Math.max(Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
    const c = Math.max(Math.abs(p3.x - p2.x), Math.abs(p3.y - p2.y));
    const scale = 3 * (s*s*a + 2*Math.abs(s*t)*b1 + t*t*c);
    if (Math.max(Math.abs(direction.x), Math.abs(direction.y)) <= 8 * Number.EPSILON * scale) {
      // An even-order leading term reverses direction. For a cubic stall
      // with zero second derivative, the endpoint chord follows the tangent.
      const second = cubicSecondDerivative(b, t);
      const bound = 6 * (Math.abs(s)*(a+b1) + Math.abs(t)*(b1+c));
      if (Math.max(Math.abs(second.x), Math.abs(second.y)) > 8 * Number.EPSILON * bound) return null;
      direction = p3.subtract(p0);
    }
  }
  const length = direction.length();
  return length && Number.isFinite(length) ? direction.divide(length) : null;
}

export function cubicSecondDerivative(b: BezierSegment, t: number): Point {
  const s = 1 - t;
  return new Point(
    6 * s * (b.p2.x - 2 * b.p1.x + b.p0.x) + 6 * t * (b.p3.x - 2 * b.p2.x + b.p1.x),
    6 * s * (b.p2.y - 2 * b.p1.y + b.p0.y) + 6 * t * (b.p3.y - 2 * b.p2.y + b.p1.y)
  );
}

/**
 * Where the curve stops in x, then in y: the roots of the derivative strictly inside the curve.
 * A root of both axes comes twice, once for each.
 * The default margin suppresses near-endpoint splits. Use zero for bounds.
 */
export function cubicExtrema(b: BezierSegment, endpointMargin = 1e-4): number[] {
  const roots: number[] = [];
  const add = (t: number) => {
    if (endpointMargin < t && t < 1 - endpointMargin) roots.push(t);
  };
  const axes = [[b.p0.x, b.p1.x, b.p2.x, b.p3.x], [b.p0.y, b.p1.y, b.p2.y, b.p3.y]];
  for (const [v0, v1, v2, v3] of axes) {
    // Normalize the derivative so the tolerance is independent of drawing units.
    const d0 = v1 - v0, d1 = v2 - v1, d2 = v3 - v2;
    const scale = Math.max(Math.abs(d0), Math.abs(d1), Math.abs(d2));
    if (scale === 0) continue;
    const k2 = (d0 - 2 * d1 + d2) / scale;
    const k1 = 2 * (d1 - d0) / scale;
    const k0 = d0 / scale;
    if (Math.abs(k2) < 1e-12) {
      if (Math.abs(k1) >= 1e-12) add(-k0 / k1);
      continue;
    }
    const discriminant = k1 * k1 - 4 * k0 * k2;
    if (discriminant < 0) {
      if (Math.abs(discriminant) < 1e-12) add(-k1 / (2 * k2));
      continue;
    }
    const root = Math.sqrt(discriminant);
    add((-k1 + root) / (2 * k2));
    add((-k1 - root) / (2 * k2));
  }
  return roots;
}

/** One Newton–Raphson step towards the parameter of the point on `b` nearest to `p` (Schneider 1990). */
export function newtonNearestT(b: BezierSegment, p: Point, t: number): number {
  const q = cubicPoint(b, t);
  const d1 = cubicDerivative(b, t);
  const d2 = cubicSecondDerivative(b, t);
  const diff = q.subtract(p);
  const numerator = diff.dot(d1);
  const denominator = d1.dot(d1) + diff.dot(d2);
  if (Math.abs(denominator) < 1e-12) return t;
  return Math.max(0, Math.min(1, t - numerator / denominator));
}

const NEAREST_SAMPLES = 32;

/** Distance from `p` to the curve: a coarse scan, then Newton refinement. */
export function distanceToCubic(b: BezierSegment, p: Point): number {
  let bestT = 0;
  let bestDist = Infinity;
  for (let i = 0; i <= NEAREST_SAMPLES; i++) {
    const t = i / NEAREST_SAMPLES;
    const d = cubicPoint(b, t).distance(p);
    if (d < bestDist) {
      bestDist = d;
      bestT = t;
    }
  }
  for (let i = 0; i < 4; i++) {
    bestT = newtonNearestT(b, p, bestT);
  }
  return Math.min(bestDist, cubicPoint(b, bestT).distance(p));
}

/** De Casteljau split at `t`: the two halves together trace the same curve. */
export function splitCubic(b: BezierSegment, t: number): [BezierSegment, BezierSegment] {
  const lerp = (p: Point, q: Point) => p.add(q.subtract(p).multiply(t));
  const p01 = lerp(b.p0, b.p1);
  const p12 = lerp(b.p1, b.p2);
  const p23 = lerp(b.p2, b.p3);
  const p012 = lerp(p01, p12);
  const p123 = lerp(p12, p23);
  const mid = lerp(p012, p123);
  return [
    { p0: b.p0, p1: p01, p2: p012, p3: mid },
    { p0: mid, p1: p123, p2: p23, p3: b.p3 }
  ];
}

/** Signed curvature. A stationary point has no defined tangent and returns zero. */
export function cubicCurvature(curve: BezierSegment, t: number): number {
  const tangent = cubicDerivative(curve, t);
  const speedSq = tangent.dot(tangent);
  if (speedSq < 1e-12) return 0;
  const speed = Math.sqrt(speedSq);
  const curvature = tangent.cross(cubicSecondDerivative(curve, t)) / (speed * speed * speed);
  return Number.isNaN(curvature) ? 0 : curvature;
}

/** Approximate the length between two parameters with Simpson's rule. */
export function cubicArcLength(curve: BezierSegment, start = 0, end = 1, steps = 16): number {
  if (!Number.isSafeInteger(steps) || steps < 1) throw new RangeError("Expected a positive step count");
  const count = steps % 2 === 0 ? steps : steps + 1;
  const dt = (end - start) / count;
  let sum = cubicDerivative(curve, start).length() + cubicDerivative(curve, end).length();
  for (let i = 1; i < count; i++) {
    sum += cubicDerivative(curve, start + i * dt).length() * (i % 2 === 1 ? 4 : 2);
  }
  return (Math.abs(dt) / 3) * sum;
}
