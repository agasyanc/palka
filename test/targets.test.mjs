import test from 'node:test'
import assert from 'node:assert/strict'
import { TargetResolver } from 'palka/targets'

test('two tools can affect shared tiles without transforming those tiles directly', () => {
  const a = { tiles: [3, 1] }, b = { tiles: [1, 2] }
  const resolver = new TargetResolver(tool => tool.tiles)
  assert.deepEqual(resolver.resolve([a, b, a]), { direct: [a, b], affected: [3, 1, 2] })
  a.tiles = []
  assert.deepEqual(resolver.resolve([a]), { direct: [a], affected: [] })
})

test('dependencies traverse cycles once without recursion or changes to the input', () => {
  const visited = []
  const resolver = new TargetResolver(x => [x], x => {
    visited.push(x)
    return [(x + 1) % 20000, x]
  })
  const input = Object.freeze([0, 0])
  const result = resolver.resolve(input)
  assert.deepEqual(result.direct, [0])
  assert.equal(visited.length, 20000)
  assert.deepEqual(result.affected, visited)
})
