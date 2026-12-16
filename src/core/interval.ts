// Private protocol shared by the standalone animation and motion bundles.
export const interval = Symbol.for('palka.track.interval')

/** Index of the outgoing interval, or the incoming one at the end or on request.
 * Out-of-range indices indicate a missing side. */
export function intervalIndex(keys: readonly { readonly time: number }[], time: number,
  side?: 'incoming' | 'outgoing'): number {
  let low = 0, high = keys.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (keys[mid].time <= time) low = mid + 1
    else high = mid
  }
  const index = low - 1
  if (keys[index]?.time === time && (side === 'incoming' || (!side && low === keys.length))) return index - 1
  return index
}

export function fraction(time: number, start: number, end: number): number {
  const span = end - start
  return Number.isFinite(span) ? (time - start) / span
    : (time / 2 - start / 2) / (end / 2 - start / 2)
}
