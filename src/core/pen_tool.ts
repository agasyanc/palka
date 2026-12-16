import { Point, snapDirection } from 'palka/geometry'
import { moveHandle } from 'palka/bezier'
import type { PathChange, PathVertex } from './path.js'

export type PenTarget =
  | { kind: 'insert', id: string, position: Point, after: string | null }
  | { kind: 'edit', vertex: PathVertex, side?: 'incoming' | 'outgoing', close?: boolean }

export interface PenModifiers { shift?: boolean, alt?: boolean }

/** One press at a time. The host resolves hits and owns selection and history. */
export class PenTool {
  readonly name = 'pen'
  private press: Point | null = null
  private target: PenTarget | null = null
  private initial: PathVertex | null = null
  private pulled: PathVertex | null = null

  constructor(private readonly threshold = 3) {
    if (!Number.isFinite(threshold) || threshold < 0) throw new RangeError('Invalid drag threshold')
  }

  get active(): boolean { return this.target !== null }
  get dragging(): boolean { return this.pulled !== null }
  get preview(): PathVertex | null { return this.pulled ?? this.initial }

  /** Constrain the next anchor in document coordinates, before host rounding. */
  place(position: Point, from?: Point | null, shift = false): Point {
    return from && shift ? from.add(snapDirection(position.subtract(from), Math.PI / 4)) : position.copy()
  }

  pointerdown(screen: Point, target: PenTarget): PathVertex {
    if (this.active) throw new Error('Finish or cancel the previous pen gesture')
    const v: PathVertex = target.kind === 'edit' ? target.vertex : {
      id: target.id, position: target.position, mode: 'free', incoming: null, outgoing: null
    }
    this.press = screen.copy()
    this.target = { ...target }
    this.initial = { ...v, position: v.position.copy(), incoming: v.incoming?.copy() ?? null,
      outgoing: v.outgoing?.copy() ?? null }
    return this.initial
  }

  /** Screen pixels gate the drag. All returned handles are local offsets. */
  pointerdrag(screen: Point, position: Point, modifiers: PenModifiers = {}): PathVertex | null {
    const v = this.initial
    if (!v || !this.press || !this.target) return null
    if (!this.pulled && this.press.distance(screen) <= this.threshold) return null
    const offset = position.subtract(v.position)
    if (modifiers.shift) {
      if (Math.abs(offset.x) > Math.abs(offset.y)) offset.y = 0
      else offset.x = 0
    }
    const side = this.target.kind === 'edit' ? this.target.side : undefined
    const mode = modifiers.alt ? 'free' : side ? v.mode : 'mirrored'
    const pair = moveHandle({ incoming: v.incoming ?? Point.zero(), outgoing: v.outgoing ?? Point.zero() },
      side ?? 'outgoing', offset, mode)
    this.pulled = { ...v, mode,
      incoming: side === 'outgoing' && !v.incoming ? null : pair.incoming,
      outgoing: side === 'incoming' && !v.outgoing ? null : pair.outgoing }
    return this.pulled
  }

  /** Apply once to the pre-press document. A click on an existing point is a no-op. */
  pointerup(): PathChange[] {
    const target = this.target, vertex = this.preview
    if (!target || !vertex) return []
    const changes: PathChange[] = []
    if (target.kind === 'insert') changes.push({ kind: 'insert', after: target.after, vertex })
    else {
      if (target.close) changes.push({ kind: 'close', closed: true })
      if (this.pulled) {
        const { id, incoming, outgoing, mode } = vertex
        changes.push({ kind: 'update', id, fields: { incoming, outgoing, mode } })
      }
    }
    this.cancel()
    return changes
  }

  cancel(): boolean {
    const active = this.active
    this.press = this.target = this.initial = this.pulled = null
    return active
  }

  deactivate(): void { this.cancel() }
}
