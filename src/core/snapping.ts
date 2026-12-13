/** Nearest stop strictly within tolerance. The first stop wins a tie. */
export function snapValue(value: number, stops: readonly number[], tolerance = Infinity): number {
  let nearest = value
  let distance = tolerance
  for (const stop of stops) {
    const gap = Math.abs(stop - value)
    if (gap < distance) {
      nearest = stop
      distance = gap
    }
  }
  return nearest
}

/** Use the same units for angle and step. Preserve turns and direction. */
export function snapAngle(angle: number, step: number): number {
  if (!(step > 0) || !Number.isFinite(step)) return angle
  return Math.round(angle / step) * step
}
