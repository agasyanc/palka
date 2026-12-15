import { Watcher } from 'palka/events'
import type { Rectangle } from 'palka/geometry'
import type { PanelHandle, ScreenArea } from './layout.js'
import { resolvePlacement, type PlacementOptions, type PanelPlacement } from './panel_placement.js'

export interface PanelDefinition extends PlacementOptions { visible?: boolean }
export interface PanelState {
  readonly rect: Readonly<Rectangle>
  readonly visible: boolean
  readonly order: number
}
export interface LayoutPanel extends PanelHandle {
  show(): void
  hide(): void
  bringToFront(): void
  reset(): void
  release(): void
}
interface Override { visible?: boolean; placement?: PanelPlacement }
export interface PanelSnapshot {
  version: 1
  panels: Record<string, Override>
  order: string[]
}
export interface LayoutChange {
  reason: 'register' | 'release' | 'visibility' | 'order' | 'placement' | 'resize' | 'restore' | 'reset'
  ids: readonly string[]
  persist: boolean
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function copyBounds({ left, top, width, height }: ScreenArea) {
  if (![left, top, width, height, left + width, top + height].every(Number.isFinite) || width < 0 || height < 0)
    throw new RangeError('Invalid workspace bounds')
  return { left, top, width, height }
}

const keys = ['left', 'right', 'top', 'bottom', 'centerX', 'centerY', 'width', 'height'] as const
const placementKeys = new Set<string>(keys)
function equalPlacement(a: PanelPlacement, b: PanelPlacement) {
  return keys.every(key => a[key] === b[key])
}

function equalRect(a: ScreenArea, b: ScreenArea) {
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height
}

/** Persistent preferences and mounted panels have separate lifetimes. */
export class PanelLayout extends Watcher {
  private bounds: ScreenArea
  private definitions = new Map<string, PanelDefinition>()
  private overrides = new Map<string, Override>()
  private stack: string[] = []
  private mounted: readonly string[] = Object.freeze([])
  private states = new Map<string, PanelState>()

  constructor(bounds: ScreenArea = { left: 0, top: 0, width: 0, height: 0 }) {
    super()
    this.bounds = copyBounds(bounds)
  }

  get order() { return this.mounted }
  get(id: string) { return this.states.get(id) }
  visible(id: string) { return this.get(id)?.visible ?? false }

  register(id: string, defaults: PanelDefinition): LayoutPanel {
    if (typeof id !== 'string' || !id || this.definitions.has(id)) throw new Error('Empty or duplicate panel id: ' + id)
    if (defaults.visible !== undefined && typeof defaults.visible !== 'boolean') throw new TypeError('Invalid visibility')
    const definition = { ...defaults, placement: { ...defaults.placement } }
    resolvePlacement({ ...definition, bounds: this.bounds })
    const layout = this
    const active = () => this.definitions.get(id) === definition
    this.definitions.set(id, definition)
    if (this.stack.indexOf(id) < 0) this.stack.push(id)
    this.refresh('register', false)
    return {
      get visible() { return active() && layout.visible(id) },
      show() { if (active()) layout.show(id) },
      hide() { if (active()) layout.hide(id) },
      toggle() { if (active()) layout.toggle(id) },
      bringToFront() { if (active()) layout.bringToFront(id) },
      reset() { if (active()) layout.reset(id) },
      release() {
        if (!active()) return
        layout.definitions.delete(id)
        layout.refresh('release', false)
      }
    }
  }

  /** Reflow responsive defaults and bounds together. User overrides always win. */
  resize(bounds: ScreenArea, defaults?: Readonly<Record<string, PanelPlacement>>) {
    if (equalRect(bounds, this.bounds) && !defaults) return
    const next = copyBounds(bounds)
    if (defaults) {
      const updates = new Map<string, PanelPlacement>()
      for (const id of Object.keys(defaults)) {
        const def = this.definitions.get(id)
        if (!def || equalPlacement(def.placement, defaults[id])) continue
        const placement = { ...defaults[id] }
        resolvePlacement({ ...def, placement, bounds: next })
        updates.set(id, placement)
      }
      if (!updates.size && equalRect(next, this.bounds)) return
      for (const [id, placement] of updates) this.definitions.get(id)!.placement = placement
    }
    this.bounds = next
    this.refresh('resize', false)
  }

  show(id: string) { this.setVisible(id, true) }
  hide(id: string) { this.setVisible(id, false) }
  toggle(id: string) { this.setVisible(id, !this.visible(id)) }

  private setVisible(id: string, visible: boolean) {
    const definition = this.definitions.get(id)
    if (!definition || this.visible(id) === visible) return
    const override = this.overrides.get(id) ?? {}
    if (visible === (definition.visible ?? true)) delete override.visible
    else override.visible = visible
    this.store(id, override)
    if (visible) this.raise(id)
    this.refresh('visibility', true)
  }

  private raise(id: string) {
    this.stack.splice(this.stack.indexOf(id), 1)
    this.stack.push(id)
  }

  bringToFront(id: string) {
    if (!this.visible(id) || this.mounted[this.mounted.length - 1] === id) return
    this.raise(id)
    this.refresh('order', true)
  }

  private store(id: string, override: Override) {
    if (override.visible === undefined && !override.placement) this.overrides.delete(id)
    else this.overrides.set(id, override)
  }

  setPlacement(id: string, placement: PanelPlacement) {
    const definition = this.definitions.get(id)
    if (!definition) return
    const override = this.overrides.get(id) ?? {}
    if (Object.keys(placement).some(k => !placementKeys.has(k))) throw new TypeError('Unknown placement field')
    if (equalPlacement(override.placement ?? definition.placement, placement)) return
    resolvePlacement({ ...definition, placement, bounds: this.bounds })
    if (equalPlacement(definition.placement, placement)) delete override.placement
    else override.placement = { ...placement }
    this.store(id, override)
    this.refresh('placement', true, id)
  }

  /** Commit the result of a drag. A click must not detach a responsive anchor. */
  setRect(id: string, rect: ScreenArea) {
    const state = this.get(id)
    if (!state || equalRect(state.rect, rect)) return
    this.setPlacement(id, { left: rect.left - this.bounds.left, top: rect.top - this.bounds.top,
      width: rect.width, height: rect.height })
  }

  reset(id?: string) {
    if (id !== undefined) {
      if (!this.overrides.delete(id)) return
    } else {
      const order = Array.from(this.definitions.keys())
      if (!this.overrides.size && order.length === this.stack.length && order.every((key, i) => this.stack[i] === key)) return
      this.overrides.clear()
      this.stack = order
    }
    this.refresh('reset', true, id)
  }

  snapshot(): PanelSnapshot {
    const panels: PanelSnapshot['panels'] = Object.create(null)
    for (const [id, override] of this.overrides) {
      panels[id] = { ...override }
      if (override.placement) panels[id].placement = { ...override.placement }
    }
    return { version: 1, order: this.stack.slice(), panels }
  }

  /** Replace preferences atomically. Unsupported or malformed data leaves the workspace intact. */
  restore(input: unknown): boolean {
    if (!record(input) || input.version !== 1 || !record(input.panels) || !Array.isArray(input.order)) return false
    const order = new Set<string>()
    for (const id of input.order) {
      if (typeof id !== 'string' || !id) return false
      order.add(id)
    }
    const next = new Map<string, Override>()
    for (const id of Object.keys(input.panels)) {
      const entry = input.panels[id]
      if (!id || !record(entry) || Object.keys(entry).some(k => k !== 'visible' && k !== 'placement')) return false
      const override: Override = {}
      if (entry.visible !== undefined) {
        if (typeof entry.visible !== 'boolean') return false
        override.visible = entry.visible
      }
      if (entry.placement !== undefined) {
        if (!record(entry.placement) || Object.keys(entry.placement).some(k => !placementKeys.has(k))) return false
        const placement = { ...entry.placement } as PanelPlacement
        try { resolvePlacement({ placement, bounds: this.bounds }) } catch { return false }
        override.placement = placement
      }
      if (override.placement || override.visible !== undefined) next.set(id, override)
    }
    for (const id of this.definitions.keys()) order.add(id)
    this.stack = Array.from(order)
    this.overrides = next
    this.refresh('restore', false)
    return true
  }

  private refresh(reason: LayoutChange['reason'], persist: boolean, changedPanel?: string) {
    const ids: string[] = []
    if (reason !== 'placement' && reason !== 'resize') {
      const order = this.stack.filter(id => this.definitions.has(id))
      if (order.length !== this.mounted.length || order.some((id, i) => this.mounted[i] !== id))
        this.mounted = Object.freeze(order)
    }
    if (reason === 'release') {
      for (const id of this.states.keys()) {
        if (!this.definitions.has(id)) { this.states.delete(id); ids.push(id) }
      }
    }
    this.mounted.forEach((id, index) => {
      const def = this.definitions.get(id)!
      const override = this.overrides.get(id)
      const visible = override?.visible ?? def.visible ?? true
      const old = this.get(id)
      let rect = old?.rect
      if (!rect || reason === 'resize' || reason === 'restore' || (reason === 'reset' && !changedPanel) || id === changedPanel) {
        const next = resolvePlacement({ ...def, placement: override?.placement ?? def.placement, bounds: this.bounds })
        if (!rect || !equalRect(rect, next)) rect = Object.freeze(next)
      }
      if (old && old.order === index && old.visible === visible && old.rect === rect) return
      this.states.set(id, Object.freeze({ rect, visible, order: index }))
      ids.push(id)
    })
    if (ids.length || persist || reason === 'resize') {
      const event: LayoutChange = { reason, ids, persist }
      this.fire('change', event)
    }
  }
}
