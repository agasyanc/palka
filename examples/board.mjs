// Run with node examples/board.mjs. Two offline replicas share a flat board.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Point } from 'palka/geometry'
import { History } from 'palka/history'
import { Scene, SceneNode } from 'palka/scene'
import { Viewport } from 'palka/viewport'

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

function openBoard(json) {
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
    const message = JSON.stringify({ id: randomUUID(), target, delta: [dx, dy] })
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

const initial = JSON.stringify({
  version: 1, applied: [],
  strokes: [
    { id: 'a', origin: [0, 0], points: [[0, 1], [6, 8], [12, 4]] },
    { id: 'b', origin: [5, 6], points: [[0, 0], [4, 4]] }
  ]
})
const alice = openBoard(initial)
const bob = openBoard(initial)
const left = new Viewport(), right = new Viewport()
left.camera.panBy(new Point(40, 20))
right.camera.zoomAt(new Point(), 2)
assert.notDeepEqual(left.renderView().matrix, right.renderView().matrix)
assert.deepEqual(JSON.parse(alice.save()), JSON.parse(initial))
const path = []
alice.scene.root.children[0].writeTo({
  moveTo: (x, y) => path.push(['M', x, y]),
  lineTo: (x, y) => path.push(['L', x, y])
})
assert.deepEqual(path, [['M', 0, 1], ['L', 6, 8], ['L', 12, 4]])

alice.move('a', 10, 0)
bob.move('a', 3, 5)
alice.receive(bob.outbox[0])
alice.history.undo()
assert.deepEqual(alice.scene.root.children[0].position, new Point(3, 5))
bob.receive(alice.outbox[1]) // Inverse arrives before the original.
bob.receive(alice.outbox[0])
bob.receive(alice.outbox[0]) // Retry.
assert.equal(bob.save(), alice.save())
alice.history.redo()
bob.receive(alice.outbox[2])
assert.equal(bob.save(), alice.save())
const reopened = openBoard(bob.save())
reopened.receive(alice.outbox[2])
assert.equal(reopened.save(), alice.save())
assert.throws(() => openBoard(initial.replace('"b"', '"a"')), /Invalid ID/)
assert.throws(() => openBoard(initial.replace('"version":1', '"version":2')), /Unknown board/)
for (const board of [alice, bob, reopened]) board.scene.dispose()
left.destroy()
right.destroy()
console.log('Two boards agree after undo, reordering, retry, redo and reload.')
