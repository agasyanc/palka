import { Point } from 'palka/geometry'
import { History } from 'palka/history'
import { Scene, SceneNode } from 'palka/scene'

function pair(value) {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isSafeInteger)) {
    throw new Error('Expected two integer coordinates')
  }
  return new Point(...value)
}

class Stroke extends SceneNode {
  constructor({ id, origin, points }) {
    super(id)
    this.position = pair(origin)
    this.points = points.map(pair)
  }

  writeTo(sink) {
    const first = this.points[0]
    sink.moveTo(first.x, first.y)
    for (let i = 1; i < this.points.length; i++) sink.lineTo(this.points[i].x, this.points[i].y)
  }

  record() {
    return {
      id: this.id,
      origin: [this.position.x, this.position.y],
      points: this.points.map(p => [p.x, p.y])
    }
  }
}

export function openBoard(json) {
  const { version, strokes, applied } = JSON.parse(json)
  if (version !== 1 || !Array.isArray(strokes) || !Array.isArray(applied)) throw new Error('Unknown board')
  const seen = new Set(applied)
  const scene = new Scene(new SceneNode('root'))
  const byId = new Map()
  for (const row of strokes) {
    if (typeof row.id !== 'string' || !row.id || row.id === 'root' || byId.has(row.id)) throw new Error('Invalid ID')
    if (!Array.isArray(row.points) || row.points.length < 2) throw new Error('Invalid stroke')
    const stroke = new Stroke(row)
    byId.set(stroke.id, stroke)
    scene.add(stroke)
  }
  const history = new History()
  const outbox = []

  function receive(message) {
    const { id, target, delta } = JSON.parse(message)
    if (typeof id !== 'string' || !id || !byId.has(target)) throw new Error('Invalid move')
    if (seen.has(id)) return
    const step = pair(delta)
    const stroke = byId.get(target)
    pair([stroke.position.x + step.x, stroke.position.y + step.y])
    seen.add(id)
    stroke.translate(step)
  }

  function send(target, dx, dy) {
    const message = JSON.stringify({ id: crypto.randomUUID(), target, delta: [dx, dy] })
    receive(message)
    outbox.push(message)
  }

  return {
    scene, history, outbox, receive,
    move(target, dx, dy) {
      // Only local actions enter history. Undo publishes a new inverse move.
      history.execute({
        execute: () => send(target, dx, dy),
        undo: () => send(target, -dx, -dy)
      })
    },
    save() {
      const strokes = scene.root.children.map(stroke => stroke.record())
      return JSON.stringify({ version: 1, strokes, applied: [...seen].sort() })
    }
  }
}
