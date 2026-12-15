import { Rectangle } from 'palka/geometry'
import type { ScreenArea } from './layout.js'

export type PanelLength = number | `${number}%`
type Horizontal =
  | { left: PanelLength; right: PanelLength; width?: never; centerX?: never }
  | { left: PanelLength; width: PanelLength; right?: never; centerX?: never }
  | { right: PanelLength; width: PanelLength; left?: never; centerX?: never }
  | { centerX: PanelLength; width: PanelLength; left?: never; right?: never }
type Vertical =
  | { top: PanelLength; bottom: PanelLength; height?: never; centerY?: never }
  | { top: PanelLength; height: PanelLength; bottom?: never; centerY?: never }
  | { bottom: PanelLength; height: PanelLength; top?: never; centerY?: never }
  | { centerY: PanelLength; height: PanelLength; top?: never; bottom?: never }

export type PanelPlacement = Horizontal & Vertical
export interface PlacementOptions {
  placement: PanelPlacement
  minWidth?: number
  minHeight?: number
  maxWidth?: number
  maxHeight?: number
}

function pixels(length: PanelLength, span: number, size = false): number {
  if (typeof length === 'number' && Number.isFinite(length) && (!size || length >= 0)) return length
  if (typeof length === 'string' && /^-?(?:\d+\.?\d*|\.\d+)%$/.test(length)) {
    const ratio = Number(length.slice(0, -1)) / 100
    const value = ratio * span
    if (Number.isFinite(value) && (!size || ratio >= 0)) return value
  }
  throw new RangeError('Expected a finite length or percentage and a non-negative size')
}

function axis(span: number, start?: PanelLength, end?: PanelLength, center?: PanelLength,
              size?: PanelLength, min = 0, max = Infinity) {
  if (!Number.isFinite(span) || span < 0 || !Number.isFinite(min) || min < 0 || typeof max !== 'number' || !(max >= min))
    throw new RangeError('Invalid panel or container limits')
  const anchors = Number(start !== undefined) + Number(end !== undefined) + Number(center !== undefined)
  if (size === undefined ? start === undefined || end === undefined || center !== undefined : anchors !== 1)
    throw new TypeError('Supply two edges, or a size with one edge or center offset')
  const a = start === undefined ? 0 : pixels(start, span)
  const b = end === undefined ? 0 : pixels(end, span)
  const wanted = size === undefined ? span - a - b : pixels(size, span, true)
  const length = Math.min(span, max, Math.max(min, wanted))
  const offset = center !== undefined ? (span - length) / 2 + pixels(center, span)
    : start !== undefined ? a : span - b - length
  return { offset: Math.max(0, Math.min(offset, span - length)), length }
}

/** All offsets are relative to the container. Return a rectangle in its coordinate system. */
export function resolvePlacement({ placement: p, bounds, minWidth, minHeight, maxWidth, maxHeight }:
  PlacementOptions & { bounds: ScreenArea }): Rectangle {
  if (!Number.isFinite(bounds.left) || !Number.isFinite(bounds.top)) throw new RangeError('Invalid origin')
  const x = axis(bounds.width, p.left, p.right, p.centerX, p.width, minWidth, maxWidth)
  const y = axis(bounds.height, p.top, p.bottom, p.centerY, p.height, minHeight, maxHeight)
  return new Rectangle(bounds.left + x.offset, bounds.top + y.offset, x.length, y.length)
}
