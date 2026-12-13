import test from 'node:test'
import assert from 'node:assert/strict'
import { InteractionController } from 'palka/interaction'

test('one active interaction receives ordered inputs and finishes once', () => {
  const controller = new InteractionController()
  const calls = []
  const edit = {
    begin() { calls.push('begin') },
    update(value) { calls.push(value) },
    commit() { calls.push('commit'); controller.cancel() },
    cancel() { calls.push('cancel') }
  }
  controller.begin(edit)
  assert.throws(() => controller.begin(edit), /already active/)
  assert.equal(controller.current, edit)
  controller.update(0)
  controller.update(8)
  controller.commit()
  controller.commit()
  controller.update(9)
  assert.equal(controller.active, false)
  controller.begin(edit)
  controller.cancel()
  controller.cancel()
  assert.deepEqual(calls, ['begin', 0, 8, 'commit', 'begin', 'cancel'])
})

test('failed setup and update cancel once, failed completion never repeats', () => {
  const controller = new InteractionController()
  for (const phase of ['begin', 'update', 'commit', 'cancel']) {
    const failure = new Error(phase)
    let cancels = 0
    const edit = { update() {}, cancel() { cancels++ }, [phase]() { throw failure } }
    assert.throws(() => {
      controller.begin(edit)
      if (phase !== 'begin') controller[phase](1)
    }, failure)
    assert.equal(controller.current, null)
    controller.cancel()
    assert.equal(cancels, phase === 'begin' || phase === 'update' ? 1 : 0)
  }
})

test('a late error in a replaced run leaves the next run active', () => {
  const controller = new InteractionController()
  const edit = {
    update() {
      controller.cancel()
      controller.begin(this)
      throw new Error('previous run')
    },
    cancel() {}, commit() {}
  }
  controller.begin(edit)
  assert.throws(() => controller.update({ x: 1 }), /previous run/)
  assert.equal(controller.current, edit)
  controller.commit()
})
