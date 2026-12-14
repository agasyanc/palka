import test from 'node:test'
import assert from 'node:assert/strict'
import { RenderCache } from 'palka/rendering'
import { CanvasPathCache } from 'palka/canvas'

const version = source => source.revision

test('entries follow source identity and version and belong to one cache', () => {
  const a = { revision: 1 }, b = { revision: 1 }
  const cache = new RenderCache(version, () => ({}))
  const original = cache.get(a), other = cache.get(b)
  assert.equal(cache.get(a), original)
  assert.notEqual(original, other)
  assert.notEqual(new RenderCache(version, () => ({})).get(a), original)
  a.revision++
  assert.notEqual(cache.get(a), original)
  assert.equal(cache.delete(a), true)
  assert.equal(cache.delete(a), false)
  assert.equal(cache.get(b), other)
  cache.clear()
  assert.notEqual(cache.get(b), other)
})

test('failed builds retry and undefined is a valid result', () => {
  const a = { revision: 1 }
  let calls = 0
  const cache = new RenderCache(version, () => {
    if (++calls === 1) throw Error('failed')
  })
  assert.throws(() => cache.get(a), /failed/)
  cache.get(a)
  cache.get(a)
  assert.equal(calls, 2)
})

test('Canvas builds local commands once per version and discards partial paths', () => {
  const previous = globalThis.Path2D
  globalThis.Path2D = class {
    commands = []
    moveTo(x, y) { this.commands.push([x, y]) }
  }
  try {
    let fail = false
    const source = {
      revision: 0,
      writeTo(sink) {
        sink.moveTo(this.revision, 9)
        if (fail) throw Error('incomplete')
      }
    }
    const cache = new CanvasPathCache(version)
    const first = cache.get(source)
    assert.equal(cache.get(source), first)
    source.revision++
    fail = true
    assert.throws(() => cache.get(source), /incomplete/)
    fail = false
    const next = cache.get(source)
    assert.notEqual(next, first)
    assert.deepEqual(next.commands, [[1, 9]])
    assert.deepEqual(first.commands, [[0, 9]])
    assert.equal(cache.delete(source), true)
    const rebuilt = cache.get(source)
    assert.notEqual(rebuilt, next)
    cache.clear()
    assert.notEqual(cache.get(source), rebuilt)
  } finally {
    if (previous === undefined) delete globalThis.Path2D
    else globalThis.Path2D = previous
  }
})
