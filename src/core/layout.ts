/** The host owns the panel and its visibility. */
export interface PanelHandle {
  readonly visible: boolean
  toggle(): void
}

/** One registry per workspace. Releasing an old registration never removes a replacement. */
export class PanelRegistry<T extends PanelHandle = PanelHandle> {
  private entries = new Map<string, { panel: T }>()

  register(name: string, panel: T): () => void {
    const entry = { panel }
    this.entries.set(name, entry)
    return () => {
      if (this.entries.get(name) === entry) this.entries.delete(name)
    }
  }

  get(name: string): T | undefined { return this.entries.get(name)?.panel }
  toggle(name: string): void { this.get(name)?.toggle() }
  show(name: string): void {
    const panel = this.get(name)
    if (panel && !panel.visible) panel.toggle()
  }
  hide(name: string): void {
    const panel = this.get(name)
    if (panel?.visible) panel.toggle()
  }
  clear(): void { this.entries.clear() }
}

export interface ScreenArea {
  left: number
  top: number
  width: number
  height: number
}

export interface EdgeReservation {
  edge: 'left' | 'right' | 'top' | 'bottom'
  rect: ScreenArea
}

/** Reserve strips to the innermost edge of each intersecting rectangle, in any order. */
export function availableArea(frame: ScreenArea, reservations: Iterable<EdgeReservation>): ScreenArea {
  const x = frame.left + frame.width
  const y = frame.top + frame.height
  let left = frame.left, top = frame.top, right = x, bottom = y
  for (const { edge, rect } of reservations) {
    const r = rect.left + rect.width
    const b = rect.top + rect.height
    if (rect.width <= 0 || rect.height <= 0 || r <= frame.left || rect.left >= x ||
        b <= frame.top || rect.top >= y) continue
    switch (edge) {
      case 'left': left = Math.max(left, Math.min(x, r)); break
      case 'right': right = Math.min(right, rect.left); break
      case 'top': top = Math.max(top, Math.min(y, b)); break
      case 'bottom': bottom = Math.min(bottom, rect.top); break
    }
  }
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

export { resolvePlacement, type PanelLength, type PanelPlacement, type PlacementOptions } from './panel_placement.js'
export * from './panel_layout.js'

/** Shared height for side docks. Central overlays can fit between their inner edges. */
export function dockHeight(top: number, bottom: number, left: number, right: number,
  overlays: Iterable<{ rect: ScreenArea; central?: boolean }>, gap = 0): number {
  let limit = bottom
  for (const { rect, central } of overlays) {
    if (rect.height <= 0) continue
    if (central && rect.left >= left + gap && rect.left + rect.width <= right - gap) continue
    limit = Math.min(limit, rect.top)
  }
  return Math.max(0, limit - top - 2 * gap)
}
