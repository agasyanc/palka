// Run with node examples/board.mjs. Two offline replicas share a flat board.
import assert from 'node:assert/strict'
import { Point } from 'palka/geometry'
import { Viewport } from 'palka/viewport'
import { openBoard } from './board.js'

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
