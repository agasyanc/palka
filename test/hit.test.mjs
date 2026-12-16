import test from 'node:test'
import assert from 'node:assert/strict'
import { HitGroup } from 'palka/hit'
import { GizmoGroup } from 'palka/gizmo'

test('caller priority, disabled sources, nested groups and early exit including falsy IDs', () => {
  const skip = () => assert.fail('not reached')
  const query = { frame: 15, shift: true }
  const overlay = new HitGroup([{ source: { hitTest: skip }, enabled: q => !q.shift }])
  const timeline = new HitGroup([
    overlay, { hitTest(q) { assert.equal(q, query); return null } },
    { hitTest: q => q.frame - 15 }, { source: { hitTest: skip }, enabled: skip }
  ])
  assert.equal(timeline.hitTest(query), 0)
  assert.equal(new HitGroup([]).hitTest(query), null)
})

test('one query can share a lazy geometry hit or miss without leaking across events', () => {
  let calls = 0
  const group = new HitGroup([
    { hitTest(q) { return q.geometry()?.locked ? 'lock' : null } },
    { hitTest: q => q.geometry() }
  ])
  const curve = { t:0.25 }
  for (const result of [curve, null, { locked:true }]) {
    let cached
    const query = { geometry() {
      if (cached === undefined) { calls++; cached = result }
      return cached
    } }
    assert.equal(group.hitTest(query), result?.locked ? 'lock' : result)
  }
  assert.equal(calls, 3)
})

test('existing gizmo groups and new sources compose in either direction', () => {
  const source = new HitGroup([{ hitTest: q => q.id }])
  const old = new GizmoGroup([{ gizmo: source, enabled: q => q.enabled }])
  const all = new HitGroup([old, { hitTest: () => 'fallback' }])
  assert.equal(all.hitTest({ enabled:false }), 'fallback')
  assert.equal(all.hitTest({ enabled:true, id:'handle' }), 'handle')
})
