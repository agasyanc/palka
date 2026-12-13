import { Point } from "palka/geometry";
import { BezierSegment } from "./cubic.js";

const TWO_PI = Math.PI * 2;

/** Counter-clockwise sweep from one angle to another, in [0, 2π). */
export function ccwSweep(fromAngle: number, toAngle: number): number {
  const sweep = (toAngle - fromAngle) % TWO_PI;
  return sweep < 0 ? sweep + TWO_PI : sweep;
}

/**
 * Cubic Béziers approximating a circular arc, at most 90° each.
 * `sweep` is signed: positive is counter-clockwise (angle grows), negative clockwise;
 * ±2π gives a full circle whose last p3 equals the first p0. A zero sweep gives no segments.
 */
export function arcSegments(center: Point, radius: number, startAngle: number, sweep: number): BezierSegment[] {
  if (sweep === 0) return [];

  const count = Math.max(1, Math.ceil((Math.abs(sweep) - 1e-9) / (Math.PI / 2)));
  const step = sweep / count;
  const k = (4 / 3) * Math.tan(Math.abs(step) / 4) * radius;
  const dir = Math.sign(sweep);

  const pointAt = (angle: number) => new Point(center.x + radius * Math.cos(angle), center.y + radius * Math.sin(angle));
  // Unit tangent in the direction of travel
  const tangentAt = (angle: number) => new Point(-Math.sin(angle) * dir, Math.cos(angle) * dir);

  const segments: BezierSegment[] = [];
  for (let i = 0; i < count; i++) {
    const a0 = startAngle + step * i;
    const a1 = i === count - 1 ? startAngle + sweep : a0 + step;
    const p0 = pointAt(a0);
    const p3 = pointAt(a1);
    segments.push({
      p0,
      p1: p0.add(tangentAt(a0).multiply(k)),
      p2: p3.subtract(tangentAt(a1).multiply(k)),
      p3
    });
  }
  return segments;
}
