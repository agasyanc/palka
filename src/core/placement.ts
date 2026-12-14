type Side = 'top' | 'bottom' | 'left' | 'right'
export type Placement = Side | `${Side}-start` | `${Side}-end`
export interface PopoverRect { x: number, y: number, width: number, height: number }
export type PopoverPoint = Pick<PopoverRect, 'x' | 'y'>
export interface PlacementOptions {
  anchor: PopoverRect | PopoverPoint
  size: Pick<PopoverRect, 'width' | 'height'>
  boundary: PopoverRect
  placement?: Placement
  padding?: number
  offset?: number
  rtl?: boolean
}

const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))

/** All inputs share one coordinate system. Prefer the requested side when both fit. */
export function placePopover({ anchor, size, boundary, placement = 'bottom-start',
  padding = 8, offset = 0, rtl = false }: PlacementOptions) {
  const w = 'width' in anchor ? anchor.width : 0
  const h = 'height' in anchor ? anchor.height : 0
  const pad = clamp(padding, 0, Math.min(boundary.width, boundary.height) / 2)
  const left = boundary.x + pad, right = boundary.x + boundary.width - pad
  const top = boundary.y + pad, bottom = boundary.y + boundary.height - pad
  const room = {
    top: anchor.y - offset - top, bottom: bottom - anchor.y - h - offset,
    left: anchor.x - offset - left, right: right - anchor.x - w - offset
  }
  let side = placement.split('-')[0] as Side
  const vertical = side === 'top' || side === 'bottom'
  const other = opposite[side]
  if (room[side] < (vertical ? size.height : size.width) && room[other] > room[side]) side = other
  const maxWidth = vertical ? right - left : clamp(room[side], 0, right - left)
  const maxHeight = vertical ? clamp(room[side], 0, bottom - top) : bottom - top
  const width = Math.min(size.width, maxWidth), height = Math.min(size.height, maxHeight)
  const align = placement.split('-')[1]
  const fraction = !align ? .5 : (align === 'end') !== (vertical && rtl) ? 1 : 0
  const x = vertical ? anchor.x + (w - width) * fraction :
    side === 'left' ? anchor.x - width - offset : anchor.x + w + offset
  const y = !vertical ? anchor.y + (h - height) * fraction :
    side === 'top' ? anchor.y - height - offset : anchor.y + h + offset
  return {
    x: clamp(x, left, right - width), y: clamp(y, top, bottom - height),
    maxWidth, maxHeight, placement: (align ? side + '-' + align : side) as Placement
  }
}
