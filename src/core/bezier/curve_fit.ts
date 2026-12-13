import { Point } from "palka/geometry";
import { BezierSegment, distanceToCubic, newtonNearestT } from "./cubic.js";

// Brush pipeline: a raw stroke → douglasPeucker → findTypedKeyPoints → fitCurveSegmentAdaptively per span.

/** Douglas–Peucker polyline simplification; always returns copies. */
export function douglasPeucker(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points.map(p => p.copy());

  function simplifySection(startIndex: number, endIndex: number, result: Point[]): void {
    const start = points[startIndex];
    const end = points[endIndex];
    let maxDist = 0;
    let index = startIndex;

    for (let i = startIndex + 1; i < endIndex; i++) {
      const dist = segmentDistance(points[i], start, end);
      if (dist > maxDist) {
        maxDist = dist;
        index = i;
      }
    }

    if (maxDist > tolerance) {
      if (index - startIndex > 1) simplifySection(startIndex, index, result);
      result.push(points[index].copy());
      if (endIndex - index > 1) simplifySection(index, endIndex, result);
    }
  }

  const result: Point[] = [points[0].copy()];
  simplifySection(0, points.length - 1, result);
  result.push(points[points.length - 1].copy());
  return result;
}

function segmentDistance(point: Point, lineStart: Point, lineEnd: Point): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const mag = dx * dx + dy * dy;
  if (mag === 0) return point.distance(lineStart);
  const t = Math.max(0, Math.min(1, ((point.x - lineStart.x) * dx + (point.y - lineStart.y) * dy) / mag));
  return Math.hypot(point.x - (lineStart.x + t * dx), point.y - (lineStart.y + t * dy));
}

/** Chord-length parameters in [0, 1], or null when the points all coincide. */
export function chordLengthParams(points: Point[]): number[] | null {
  const lengths: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + points[i].distance(points[i - 1]));
  }
  const total = lengths[lengths.length - 1];
  if (total < 1e-6) return null;
  return lengths.map(len => len / total);
}

function polylineLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += points[i].distance(points[i - 1]);
  return total;
}

/**
 * Универсальный МНК-генератор кривых Безье.
 * Поддерживает любые комбинации свободных и зафиксированных ручек:
 * - fitCubicBezier(pts, u0, u3)   --> обе зафиксированы
 * - fitCubicBezier(pts, u0, null) --> p1 зафиксирована, p2 свободна
 * - fitCubicBezier(pts, null, u3) --> p1 свободна, p2 зафиксирована
 * - fitCubicBezier(pts)           --> обе свободны
 *
 * @param points Массив точек
 * @param u0 Единичное направление первой ручки (или null, если свободна)
 * @param u3 Единичное направление второй ручки от p3 к p2 (или null, если свободна)
 * @param params Параметр t каждой точки; по умолчанию по длине хорды
 */
export function fitCubicBezier(
  points: Point[],
  u0: Point | null = null,
  u3: Point | null = null,
  params: number[] | null = null
): BezierSegment {
  const n = points.length;
  const p0 = points[0];
  const p3 = points[n - 1];

  const chordFallback = (): BezierSegment => {
    const chord = p3.subtract(p0);
    const dist = chord.length() / 3;
    const p1 = u0 ? p0.add(u0.multiply(dist)) : p0.add(chord.multiply(1 / 3));
    const p2 = u3 ? p3.add(u3.multiply(dist)) : p3.subtract(chord.multiply(1 / 3));
    return { p0, p1, p2, p3 };
  };

  // 1. Короткие отрезки
  if (n <= 2) return chordFallback();

  const totalLength = polylineLength(points);
  const u = params ?? chordLengthParams(points);
  if (!u || totalLength < 1e-6) {
    return { p0, p1: p0.copy(), p2: p3.copy(), p3 };
  }

  // 2. Суммы полиномов Бернштейна и невязок
  let s11 = 0;
  let s12 = 0;
  let s22 = 0;
  let v1 = new Point(0, 0);
  let v2 = new Point(0, 0);

  for (let i = 0; i < n; i++) {
    const t = u[i];
    const tInv = 1 - t;

    const b0 = tInv * tInv * tInv;
    const b1 = 3 * tInv * tInv * t;
    const b2 = 3 * tInv * t * t;
    const b3 = t * t * t;

    s11 += b1 * b1;
    s12 += b1 * b2;
    s22 += b2 * b2;

    // Базовый остаток R_k
    const r = new Point(points[i].x - b0 * p0.x - b3 * p3.x, points[i].y - b0 * p0.y - b3 * p3.y);
    v1 = v1.add(r.multiply(b1));
    v2 = v2.add(r.multiply(b2));
  }

  const det = s11 * s22 - s12 * s12;
  const maxHandleDist = totalLength * 1.5;
  const defaultLen = totalLength / 3;

  // Fallback при вырождении матрицы
  if (Math.abs(det) < 1e-9) return chordFallback();

  let p1: Point;
  let p2: Point;

  // 3. Единый расчет для всех 4 сценариев
  if (u0 && u3) {
    // Обе ручки зафиксированы
    const v1_adj = v1.subtract(p0.multiply(s11)).subtract(p3.multiply(s12));
    const v2_adj = v2.subtract(p0.multiply(s12)).subtract(p3.multiply(s22));

    const x1 = u0.dot(v1_adj);
    const x2 = u3.dot(v2_adj);
    const c12 = s12 * u0.dot(u3);
    const detC = s11 * s22 - c12 * c12;

    let alpha1 = Math.abs(detC) > 1e-9 ? (x1 * s22 - x2 * c12) / detC : defaultLen;
    let alpha2 = Math.abs(detC) > 1e-9 ? (s11 * x2 - c12 * x1) / detC : defaultLen;

    if (alpha1 <= 0 || isNaN(alpha1)) alpha1 = defaultLen;
    if (alpha2 <= 0 || isNaN(alpha2)) alpha2 = defaultLen;

    p1 = p0.add(u0.multiply(Math.min(alpha1, maxHandleDist)));
    p2 = p3.add(u3.multiply(Math.min(alpha2, maxHandleDist)));
  } else if (u0 && !u3) {
    // Начало зафиксировано, конец свободен
    const v1_adj = v1.subtract(p0.multiply(s11));
    const v2_adj = v2.subtract(p0.multiply(s12));

    let alpha1 = (u0.dot(v1_adj) * s22 - u0.dot(v2_adj) * s12) / det;
    if (alpha1 <= 0 || isNaN(alpha1)) alpha1 = defaultLen;
    alpha1 = Math.min(alpha1, maxHandleDist);

    p1 = p0.add(u0.multiply(alpha1));
    p2 = v2_adj.subtract(u0.multiply(alpha1 * s12)).multiply(1 / s22);
  } else if (!u0 && u3) {
    // Начало свободно, конец зафиксирован
    const v1_adj = v1.subtract(p3.multiply(s12));
    const v2_adj = v2.subtract(p3.multiply(s22));

    let alpha2 = (u3.dot(v2_adj) * s11 - u3.dot(v1_adj) * s12) / det;
    if (alpha2 <= 0 || isNaN(alpha2)) alpha2 = defaultLen;
    alpha2 = Math.min(alpha2, maxHandleDist);

    p2 = p3.add(u3.multiply(alpha2));
    p1 = v1_adj.subtract(u3.multiply(alpha2 * s12)).multiply(1 / s11);
  } else {
    // Обе ручки свободны
    p1 = v1.multiply(s22).subtract(v2.multiply(s12)).multiply(1 / det);
    p2 = v2.multiply(s11).subtract(v1.multiply(s12)).multiply(1 / det);
  }

  // 4. Защита свободных ручек от выбросов
  if (!u0 && p0.distance(p1) > maxHandleDist) {
    p1 = p0.add(p1.subtract(p0).normalize().multiply(maxHandleDist));
  }
  if (!u3 && p3.distance(p2) > maxHandleDist) {
    p2 = p3.add(p2.subtract(p3).normalize().multiply(maxHandleDist));
  }

  return { p0, p1, p2, p3 };
}

/** Moves each parameter towards its point's nearest point on `bezier`; the ends stay at 0 and 1. */
export function reparameterize(points: Point[], bezier: BezierSegment, params: number[]): number[] {
  const last = params.length - 1;
  return params.map((t, i) => (i === 0 || i === last ? t : newtonNearestT(bezier, points[i], t)));
}

export interface FitErrorResult {
  maxDistance: number;    // Максимальное расстояние от точки до кривой
  maxIndex: number;       // Индекс точки максимального отклонения
  maxPoint: Point;        // Координаты точки максимального отклонения
  errorPercent: number;   // Ошибка в процентах относительно длины хорды
  rmsDistance: number;    // Среднеквадратичное отклонение
}

/** Погрешность: расстояние от каждой точки до ближайшей точки кривой. */
export function computeCurveFitError(points: Point[], bezier: BezierSegment): FitErrorResult {
  const n = points.length;
  if (n === 0) {
    return { maxDistance: 0, maxIndex: 0, maxPoint: bezier.p0.copy(), errorPercent: 0, rmsDistance: 0 };
  }

  let maxDistance = 0;
  let maxIndex = 0;
  let sumSqDistance = 0;

  for (let i = 0; i < n; i++) {
    const dist = distanceToCubic(bezier, points[i]);
    sumSqDistance += dist * dist;
    if (dist > maxDistance) {
      maxDistance = dist;
      maxIndex = i;
    }
  }

  const chordLength = bezier.p0.distance(bezier.p3);
  return {
    maxDistance,
    maxIndex,
    maxPoint: points[maxIndex],
    errorPercent: chordLength > 1e-6 ? (maxDistance / chordLength) * 100 : 0,
    rmsDistance: Math.sqrt(sumSqDistance / n)
  };
}

export interface AdaptiveSegmentResult {
  bezier: BezierSegment;
  error: FitErrorResult;
  isSplit: boolean;
}

const REPARAMETERIZE_ITERATIONS = 4;

/**
 * Адаптивная аппроксимация сегмента: подгонка с репараметризацией (Schneider),
 * затем рекурсивное разбиение при превышении порога ошибки (в px или %).
 */
export function fitCurveSegmentAdaptively(
  points: Point[],
  u0: Point | null = null,
  u3: Point | null = null,
  maxTolerancePx: number = 1.5,
  maxErrorPercent: number = 3.0,
  maxDepth: number = 3,
  isSplit: boolean = false
): AdaptiveSegmentResult[] {
  const isAccurate = (e: FitErrorResult) => e.maxDistance <= maxTolerancePx && e.errorPercent <= maxErrorPercent;

  let params = chordLengthParams(points);
  let bezier = fitCubicBezier(points, u0, u3, params);
  let error = computeCurveFitError(points, bezier);

  for (let i = 0; params && points.length > 2 && i < REPARAMETERIZE_ITERATIONS && !isAccurate(error); i++) {
    params = reparameterize(points, bezier, params);
    const next = fitCubicBezier(points, u0, u3, params);
    const nextError = computeCurveFitError(points, next);
    if (nextError.maxDistance >= error.maxDistance) break;
    bezier = next;
    error = nextError;
  }

  if (isAccurate(error) || points.length <= 3 || maxDepth <= 0) {
    return [{ bezier, error, isSplit }];
  }

  // Точка разреза — место максимальной ошибки
  let splitIdx = error.maxIndex;
  if (splitIdx <= 0) splitIdx = 1;
  if (splitIdx >= points.length - 1) splitIdx = points.length - 2;

  const leftPoints = points.slice(0, splitIdx + 1);
  const rightPoints = points.slice(splitIdx);

  // Касательная в точке разреза с защитой от шума (адаптивное плечо)
  const currPt = points[splitIdx];
  const lookDist = Math.max(4, maxTolerancePx * 3);
  let prevPt = points[0];
  for (let j = splitIdx - 1; j >= 0; j--) {
    if (currPt.distance(points[j]) >= lookDist || j === 0) {
      prevPt = points[j];
      break;
    }
  }
  let nextPt = points[points.length - 1];
  for (let j = splitIdx + 1; j < points.length; j++) {
    if (currPt.distance(points[j]) >= lookDist || j === points.length - 1) {
      nextPt = points[j];
      break;
    }
  }
  const splitVec = nextPt.subtract(prevPt);
  const splitTangent = splitVec.length() > 1e-4 ? splitVec.normalize() : new Point(1, 0);

  const leftSegments = fitCurveSegmentAdaptively(
    leftPoints, u0, splitTangent.multiply(-1), maxTolerancePx, maxErrorPercent, maxDepth - 1, true
  );
  const rightSegments = fitCurveSegmentAdaptively(
    rightPoints, splitTangent, u3, maxTolerancePx, maxErrorPercent, maxDepth - 1, true
  );

  return leftSegments.concat(rightSegments);
}

export type KeyPointType =
  | 'x-extremum' // Гладкий экстремум по X (ручки строго вертикальны)
  | 'y-extremum' // Гладкий экстремум по Y (ручки строго горизонтальны)
  | 'corner'     // Острый угол (ручки независимы)
  | 'endpoint';  // Начало или конец открытого контура

export interface KeyPoint {
  index: number;
  point: Point;
  isSmooth: boolean;
  type: KeyPointType;
  inTangent: Point;  // Единичный вектор входящей касательной (к точке)
  outTangent: Point; // Единичный вектор исходящей касательной (от точки)
}

/**
 * Indices where one coordinate turns back. The extremum is the farthest point reached
 * before the coordinate moves back by more than `tolerance`; on a flat run at that
 * value (pointer coordinates are often whole pixels) it is the middle of the run.
 */
function coordinateExtrema(points: Point[], coord: (p: Point) => number, tolerance: number): Set<number> {
  const result = new Set<number>();
  let dir = 0;
  let extreme = 0;
  let extremeEnd = 0;

  for (let i = 1; i < points.length; i++) {
    const d = coord(points[i]) - coord(points[extreme]);
    if (dir === 0) {
      if (Math.abs(d) > tolerance) {
        dir = Math.sign(d);
        extreme = extremeEnd = i;
      }
    } else if (d * dir > 0) {
      extreme = extremeEnd = i;
    } else if (d === 0) {
      extremeEnd = i;
    } else if (-d * dir > tolerance) {
      result.add(Math.round((extreme + extremeEnd) / 2));
      dir = -dir;
      extreme = extremeEnd = i;
    }
  }
  return result;
}

export function findTypedKeyPoints(
  points: Point[],
  tolerance: number = 1.0,
  angleThresholdDeg: number = 35 // Порог острого угла
): KeyPoint[] {
  const n = points.length;
  if (n <= 2) {
    return points.map((p, i) => ({
      index: i,
      point: p,
      isSmooth: false,
      type: 'endpoint',
      inTangent: new Point(0, 0),
      outTangent: new Point(0, 0)
    }));
  }

  // 1. Координатные экстремумы (X и Y)
  const xExtremumSet = coordinateExtrema(points, p => p.x, tolerance);
  const yExtremumSet = coordinateExtrema(points, p => p.y, tolerance);

  // 2. Острые углы с адаптивным плечом (Lookahead)
  const cornerMap = new Map<number, { vIn: Point; vOut: Point }>();
  const lookDistance = Math.max(3, tolerance * 3);

  for (let i = 1; i < n - 1; i++) {
    const curr = points[i];

    let prev = points[0];
    for (let j = i - 1; j >= 0; j--) {
      if (curr.distance(points[j]) >= lookDistance || j === 0) {
        prev = points[j];
        break;
      }
    }

    let next = points[n - 1];
    for (let j = i + 1; j < n; j++) {
      if (curr.distance(points[j]) >= lookDistance || j === n - 1) {
        next = points[j];
        break;
      }
    }

    const vIn = curr.subtract(prev);
    const vOut = next.subtract(curr);
    const lenIn = vIn.length();
    const lenOut = vOut.length();

    if (lenIn > 0.001 && lenOut > 0.001) {
      const cosAngle = Math.max(-1, Math.min(1, vIn.dot(vOut) / (lenIn * lenOut)));
      const turningAngleDeg = Math.acos(cosAngle) * (180 / Math.PI);
      if (turningAngleDeg >= angleThresholdDeg) {
        cornerMap.set(i, { vIn: vIn.normalize(), vOut: vOut.normalize() });
      }
    }
  }

  // 3. Объединение индексов и типизация каждого узла
  const allIndices = new Set<number>([0, n - 1]);
  xExtremumSet.forEach(idx => allIndices.add(idx));
  yExtremumSet.forEach(idx => allIndices.add(idx));
  cornerMap.forEach((_, idx) => allIndices.add(idx));

  const sortedIndices = Array.from(allIndices).sort((a, b) => a - b);
  const result: KeyPoint[] = [];

  for (const idx of sortedIndices) {
    const pt = points[idx];

    // А. Концы контура
    if (idx === 0 || idx === n - 1) {
      result.push({
        index: idx,
        point: pt,
        isSmooth: false,
        type: 'endpoint',
        inTangent: idx === 0 ? new Point(0, 0) : points[idx].subtract(points[idx - 1]).normalize(),
        outTangent: idx === 0 ? points[1].subtract(points[0]).normalize() : new Point(0, 0)
      });
      continue;
    }

    // Б. Острый угол (приоритет №1)
    const corner = cornerMap.get(idx);
    if (corner) {
      result.push({ index: idx, point: pt, isSmooth: false, type: 'corner', inTangent: corner.vIn, outTangent: corner.vOut });
      continue;
    }

    // В. Гладкий экстремум по Y (касательная строго горизонтальна)
    if (yExtremumSet.has(idx)) {
      const dirX = points[idx + 1].x >= points[idx - 1].x ? 1 : -1;
      const tangent = new Point(dirX, 0);
      result.push({ index: idx, point: pt, isSmooth: true, type: 'y-extremum', inTangent: tangent, outTangent: tangent });
      continue;
    }

    // Г. Гладкий экстремум по X (касательная строго вертикальна); других индексов здесь нет
    const dirY = points[idx + 1].y >= points[idx - 1].y ? 1 : -1;
    const tangent = new Point(0, dirY);
    result.push({ index: idx, point: pt, isSmooth: true, type: 'x-extremum', inTangent: tangent, outTangent: tangent });
  }

  return result;
}
