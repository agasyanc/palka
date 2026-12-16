import { Curve, Interpolator, Track, type PropertyAddress } from 'palka/animation'
import { moveHandle, type BezierHandles, type HandleMode } from 'palka/bezier'
import { Point } from 'palka/geometry'
import { CubicMotion } from 'palka/motion'
import type { Interaction } from './interaction.js'
import type { KeyframeEditor } from './keyframes.js'

type Side = keyof BezierHandles

type Key<V> = Track<unknown, V>['keys'][number]

interface Handle<V> {
  offset: Point
  replace(offset: Point): Key<V>
}

function edit<T, V>(editor: KeyframeEditor, address: PropertyAddress<T, V>, time: number,
  side: Side, mode: HandleMode,
  handle: (key: Key<V>, rule: Interpolator<V>, side: Side) => Handle<V> | undefined,
  constrain?: (offset: Point, side: Side) => Point): Interaction<Point> | null {
  if (side !== 'incoming' && side !== 'outgoing') throw new RangeError('Unknown handle side')
  const track = editor.track(address)
  if (!track) return null
  const index = track.keys.findIndex(key => key.time === time)
  if (index < 0) return null
  const read = (part: Side) => {
    const i = part === 'incoming' ? index - 1 : index
    const key = track.keys[i]
    if (!key || !track.keys[i + 1] || key.domain) return
    const rule = key.interpolator ?? track.interpolator
    if (!Interpolator.isStep(rule)) return handle(key, rule, part)
  }
  const incoming = read('incoming'), outgoing = read('outgoing')
  const active = side === 'incoming' ? incoming : outgoing
  if (!active || (mode !== 'free' && (!incoming || !outgoing))) return null
  const pair = { incoming: incoming?.offset ?? Point.zero(), outgoing: outgoing?.offset ?? Point.zero() }
  return editor.editTrack(address, (initial, offset: Point) => {
    const input = constrain ? constrain(offset, side) : offset
    if (input.equals(active.offset)) return initial
    const moved = moveHandle(pair, side, input, mode)
    const keys = initial.keys.slice()
    if (incoming && !incoming.offset.equals(moved.incoming)) keys[index - 1] = incoming.replace(moved.incoming)
    if (outgoing && !outgoing.offset.equals(moved.outgoing)) keys[index] = outgoing.replace(moved.outgoing)
    return new Track(initial.address, keys, initial.interpolator)
  })
}

/** Input is a vector relative to the keyed position, in path coordinates. */
export function editSpatialHandle<T>(editor: KeyframeEditor, address: PropertyAddress<T, Point>,
  time: number, side: Side, mode: HandleMode = 'free'): Interaction<Point> | null {
  return edit(editor, address, time, side, mode, (key, path, part) => {
    if (!(path instanceof CubicMotion)) return
    return {
      offset: path[part],
      replace: offset => ({ ...key, interpolator: new CubicMotion(
        part === 'outgoing' ? offset : path.outgoing, part === 'incoming' ? offset : path.incoming, path) })
    }
  })
}

const linear = [1/3, 1/3, 2/3, 2/3] as const

/** Input is relative to the key in local (time, progress) units. Y can overshoot. */
export function editTemporalHandle<T, V>(editor: KeyframeEditor, address: PropertyAddress<T, V>,
  time: number, side: Side, mode: HandleMode = 'free'): Interaction<Point> | null {
  return edit(editor, address, time, side, mode, (key, _, part) => {
    const curve = key.curve
    const controls = !curve || curve === Curve.linear ? linear : curve.controls
    if (!controls) return
    const [x1,y1,x2,y2] = controls
    const incoming = part === 'incoming'
    return {
      offset: incoming ? new Point(x2-1,y2-1) : new Point(x1,y1),
      replace(offset) {
        // An aligned opposite handle can be longer than the interval.
        // Shorten along its ray to preserve the tangent at the time limit.
        const x = Math.max(-1, Math.min(1, offset.x))
        const y = offset.y / Math.max(1, Math.abs(offset.x))
        return { ...key, curve: incoming ? Curve.bezier(x1,y1,1+x,1+y) : Curve.bezier(x,y,x2,y2) }
      }
    }
  }, (offset, part) => {
    if (!Number.isFinite(offset.x)) throw new RangeError('Expected finite time offset')
    const min = part === 'incoming' ? -1 : 0
    return new Point(Math.max(min, Math.min(min+1, offset.x)), offset.y)
  })
}
