import { Point, Rectangle, snapDirection, type PathSink, type PathSource } from 'palka/geometry'
import { cubicExtrema, cubicPoint, moveHandle, splitCubic, type HandleMode } from 'palka/bezier'

export interface PathVertex {
  readonly id: string
  readonly position: Point
  readonly incoming: Point | null
  readonly outgoing: Point | null
  readonly mode: HandleMode
}

type VertexGeometry = Omit<PathVertex, 'id'>
type Controls = Omit<VertexGeometry, 'position'>

/** Translate from an initial local snapshot. Handles are offsets, not positions. */
export function translateVertex(vertex: VertexGeometry, delta: Point,
  options?: { keepHandlesFixed?: boolean }): VertexGeometry {
  const { position, incoming, outgoing, mode } = vertex
  const fixed = options?.keepHandlesFixed
  return {
    position: position.add(delta),
    incoming: fixed && incoming ? incoming.subtract(delta) : incoming,
    outgoing: fixed && outgoing ? outgoing.subtract(delta) : outgoing,
    mode: fixed ? 'free' : mode
  }
}

/** Move an existing control by a local displacement. Never create its missing partner. */
export function translateHandle(vertex: Controls, side: 'incoming' | 'outgoing', delta: Point,
  options?: { mode?: HandleMode, angleStep?: number }): Controls {
  const current = vertex[side]
  if (!current) throw new RangeError('Missing handle')
  const mode = options?.mode ?? vertex.mode
  const offset = current.add(delta)
  const target = options?.angleStep ? snapDirection(offset, options.angleStep) : offset
  const moved = moveHandle({
    incoming: vertex.incoming ?? Point.zero(),
    outgoing: vertex.outgoing ?? Point.zero()
  }, side, target, mode)
  return {
    incoming: vertex.incoming && moved.incoming,
    outgoing: vertex.outgoing && moved.outgoing,
    mode
  }
}

export interface PathReader extends PathSource {
  readonly size: number
  readonly closed: boolean
  vertex(index: number): PathVertex
  indexOf(id: string): number
}

/** Tight local bounds without stroke or transform. Includes the closing cubic. */
export function pathBounds(path: Pick<PathReader, 'size' | 'vertex' | 'closed'>): Rectangle | null {
  const {size, closed} = path
  if (!size) return null
  const first = path.vertex(0)
  let left = first.position.x, top = first.position.y, right = left, bottom = top
  function include({x, y}: Point): void {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  function outside({x, y}: Point): boolean {
    return x < left || x > right || y < top || y > bottom
  }
  let a = first
  for (let i = 1; i < size + Number(closed && size > 1); i++) {
    const b = i === size ? first : path.vertex(i)
    include(b.position)
    if (a.outgoing || b.incoming) {
      const curve = {
        p0: a.position, p1: a.outgoing ? a.position.add(a.outgoing) : a.position,
        p2: b.incoming ? b.position.add(b.incoming) : b.position, p3: b.position
      }
      // A cubic lies inside the convex hull of its controls.
      if (outside(curve.p1) || outside(curve.p2)) {
        for (const t of cubicExtrema(curve, 0)) include(cubicPoint(curve, t))
      }
    }
    a = b
  }
  return new Rectangle(left, top, right - left, bottom - top)
}

type Fields = Partial<VertexGeometry>
type Insert = { kind: 'insert', after: string | null, vertex: PathVertex }
type Update = { kind: 'update', id: string, fields: Fields }
export type PathChange = Insert | Update | { kind: 'remove', id: string } | { kind: 'close', closed: boolean }

export interface EditablePath extends PathReader {
  apply(changes: readonly PathChange[]): void
}

function checkId(id: string): void {
  if (typeof id !== 'string' || !id.trim()) throw new Error('Empty vertex ID')
}

function copy(p: Point): Point {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new RangeError('Invalid vertex coordinates')
  return Object.freeze(new Point(p.x, p.y))
}

function vertex(v: PathVertex): PathVertex {
  checkId(v.id)
  if (v.mode !== 'free' && v.mode !== 'aligned' && v.mode !== 'mirrored') throw new Error('Invalid handle mode')
  return Object.freeze({ id: v.id, position: copy(v.position), mode: v.mode,
    incoming: v.incoming === null ? null : copy(v.incoming),
    outgoing: v.outgoing === null ? null : copy(v.outgoing) })
}

type Split = readonly [Insert] | readonly [
  Update & { fields: { outgoing: Point } }, Insert, Update & { fields: { incoming: Point } }
]

/** Plan an exact local split using only the two endpoints. Offsets are anchor-relative. */
export function splitEdge(a: Pick<PathVertex, 'id' | 'position' | 'outgoing'>,
  b: Pick<PathVertex, 'id' | 'position' | 'incoming'>, t: number, id: string): Split {
  if (!Number.isFinite(t) || !(t > 0 && t < 1)) throw new RangeError('Expected an interior split')
  checkId(id)
  if (id === a.id || id === b.id) throw new Error('Duplicate vertex ID')
  const insert = (position: Point, incoming: Point | null, outgoing: Point | null): Insert => ({
    kind: 'insert', after: a.id, vertex: { id, position, incoming, outgoing, mode: incoming ? 'aligned' : 'free' }
  })
  if (!a.outgoing && !b.incoming) return [insert(a.position.lerp(b.position, t), null, null)]
  const [l, r] = splitCubic({
    p0: a.position, p1: a.outgoing ? a.position.add(a.outgoing) : a.position,
    p2: b.incoming ? b.position.add(b.incoming) : b.position, p3: b.position
  }, t)
  return [
    { kind: 'update', id: a.id, fields: { outgoing: l.p1.subtract(l.p0) } },
    insert(l.p3, l.p2.subtract(l.p3), r.p1.subtract(r.p0)),
    { kind: 'update', id: b.id, fields: { incoming: r.p2.subtract(r.p3) } }
  ]
}

export function splitSegment(path: PathReader, index: number, t: number, id: string): Split {
  if (!Number.isInteger(index) || index < 0 || path.size < 2 || index >= path.size - (path.closed ? 0 : 1))
    throw new RangeError('Missing segment')
  return splitEdge(path.vertex(index), path.vertex((index + 1) % path.size), t, id)
}

export interface PathOptions {
  vertices?: readonly PathVertex[]
  closed?: boolean
  createId?: () => string
}

type Row = { index: number, value: PathVertex }

/** Single contour. The caller owns history, rendering and document identity. */
export class Path implements EditablePath {
  private readonly rows: Row[]
  private readonly byId = new Map<string, Row>()
  private readonly createId: () => string
  private sequence = 0
  private loop: boolean
  private geometry = 0
  private topology = 0
  private boundsVersion = -1
  private cachedBounds: Rectangle | null = null

  constructor(options: PathOptions = {}) {
    this.createId = options.createId ?? (() => {
      let id: string
      do { id = 'v' + ++this.sequence } while (this.byId.has(id))
      return id
    })
    this.loop = options.closed ?? false
    this.rows = (options.vertices ?? []).map((v, index) => {
      if (this.byId.has(v.id)) throw new Error('Duplicate vertex ID')
      const row = { index, value: vertex(v) }
      this.byId.set(v.id, row)
      return row
    })
  }

  get size(): number { return this.rows.length }
  get closed(): boolean { return this.loop }
  get geometryVersion(): number { return this.geometry }
  get bounds(): Rectangle | null {
    if (this.boundsVersion !== this.geometry) {
      const box = pathBounds(this)
      this.cachedBounds = box && Object.freeze(box)
      this.boundsVersion = this.geometry
    }
    return this.cachedBounds
  }

  get topologyVersion(): number { return this.topology }

  vertex(index: number): PathVertex {
    const v = this.rows[index]
    if (!Number.isInteger(index) || !v) throw new RangeError('Missing vertex')
    return v.value
  }

  indexOf(id: string): number { return this.byId.get(id)?.index ?? -1 }

  private reindex(start: number): void {
    for (let i = start; i < this.size; i++) this.rows[i].index = i
  }

  add(position: Point): PathVertex {
    const v = vertex({ id: this.createId(), position, incoming: null, outgoing: null, mode: 'free' })
    if (this.byId.has(v.id)) throw new Error('Duplicate vertex ID')
    const row = { index: this.size, value: v }
    this.byId.set(v.id, row)
    this.rows.push(row)
    this.geometry++
    this.topology++
    return v
  }

  update(id: string, fields: Fields): void { this.apply([{ kind: 'update', id, fields }]) }
  remove(id: string): void { this.apply([{ kind: 'remove', id }]) }
  close(): void { this.apply([{ kind: 'close', closed: true }]) }
  open(): void { this.apply([{ kind: 'close', closed: false }]) }

  split(index: number, t: number): PathVertex {
    this.apply(splitSegment(this, index, t, this.createId()))
    return this.vertex(index + 1)
  }

  /** Preflight the entire batch. Coordinate-only edits stage just the touched rows. */
  apply(changes: readonly PathChange[]): void {
    let closed = this.loop, topology = false
    const staged = new Map<string, PathVertex | null>()
    const edits: (() => void)[] = []
    const get = (id: string) => {
      const row = staged.has(id) ? staged.get(id) : this.byId.get(id)?.value
      if (!row) throw new Error('Unknown vertex: ' + id)
      return row
    }
    let reordered = false
    for (const change of changes) {
      switch (change.kind) {
        case 'close':
          if (typeof change.closed !== 'boolean') throw new Error('Invalid closure')
          closed = change.closed
          break
        case 'insert': {
          const v = vertex(change.vertex)
          if (staged.has(v.id) ? staged.get(v.id) : this.byId.has(v.id)) throw new Error('Duplicate vertex ID')
          const after = change.after
          if (after !== null) get(after)
          staged.set(v.id, v)
          reordered = true
          edits.push(() => {
            const i = after === null ? -1 : this.indexOf(after)
            const row = { index: i + 1, value: v }
            this.rows.splice(i + 1, 0, row)
            this.byId.set(v.id, row)
            this.reindex(i + 2)
          })
          break
        }
        case 'remove': {
          const id = change.id
          get(id)
          staged.set(id, null)
          reordered = true
          edits.push(() => {
            const index = this.indexOf(id)
            this.rows.splice(index, 1)
            this.byId.delete(id)
            this.reindex(index)
          })
          break
        }
        case 'update': {
          const id = change.id, old = get(id)
          const next = vertex({ ...old, ...change.fields, id })
          topology ||= !!old.incoming !== !!next.incoming || !!old.outgoing !== !!next.outgoing
          staged.set(id, next)
          edits.push(() => { this.byId.get(id)!.value = next })
          break
        }
        default: throw new Error('Unknown path change')
      }
    }
    if (!edits.length && closed === this.loop) return
    for (const edit of edits) edit()
    if (topology || reordered || closed !== this.loop) this.topology++
    this.loop = closed
    this.geometry++
  }

  writeTo(sink: PathSink): void {
    if (!this.size) return
    const first = this.rows[0].value.position
    sink.moveTo(first.x, first.y)
    for (let i = 1; i < this.size + Number(this.closed && this.size > 1); i++) {
      const a = this.rows[i-1].value, b = this.rows[i % this.size].value
      if (!a.outgoing && !b.incoming) {
        if (i < this.size) sink.lineTo(b.position.x, b.position.y)
      } else {
        const c = a.outgoing ? a.position.add(a.outgoing) : a.position
        const d = b.incoming ? b.position.add(b.incoming) : b.position
        sink.bezierCurveTo(c.x, c.y, d.x, d.y, b.position.x, b.position.y)
      }
    }
    if (this.closed) sink.closePath()
  }
}

export { PenTool, type PenTarget, type PenModifiers } from './pen_tool.js'
