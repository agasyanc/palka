import test from 'node:test'
import assert from 'node:assert/strict'
import { InteractionController } from 'palka/interaction'
import { TransformInteraction } from 'palka/transform'

function fixture(fail) {
  const calls = []
  const controller = new InteractionController()
  const step = name => {
    calls.push(name)
    if (fail === name) throw new Error(name)
  }
  class ShiftTime extends TransformInteraction {
    calculate(input) {
      if (fail === 'calculate') step('calculate')
      return input.enabled ? input.seconds : undefined
    }
    apply(seconds) { step(seconds) }
  }
  const interaction = new ShiftTime({
    begin: () => step('begin'),
    beforeFirstApply: () => step('prepare'),
    updated: () => step('updated'),
    commit: () => step('commit'),
    cancel: () => step('cancel'),
    dispose: () => step('dispose')
  })
  return { calls, controller, interaction }
}

test('skipped samples leave an untouched session, preparation runs once per edit including zero', () => {
  const { calls, controller, interaction } = fixture()
  controller.begin(interaction)
  controller.update({ enabled: false })
  controller.commit()
  assert.deepEqual(calls, ['begin', 'commit', 'dispose'])
  for (const end of ['commit', 'cancel']) {
    calls.length = 0
    controller.begin(interaction)
    controller.update({ enabled: true, seconds: 0 })
    controller.update({ enabled: false })
    controller.update({ enabled: true, seconds: 4 })
    controller[end]()
    assert.deepEqual(calls, ['begin', 'prepare', 0, 'updated', 4, 'updated', end, 'dispose'])
  }
})

test('setup and update failures roll back, completion failures still release resources', () => {
  for (const fail of ['begin', 'calculate', 'prepare', 2, 'updated', 'commit', 'cancel']) {
    const { calls, controller, interaction } = fixture(fail)
    assert.throws(() => {
      controller.begin(interaction)
      controller.update({ enabled: true, seconds: 2 })
      if (fail === 'cancel') controller.cancel()
      else controller.commit()
    }, { message: String(fail) })
    assert.deepEqual(calls.slice(-2), [fail === 'commit' ? 'commit' : 'cancel', 'dispose'])
    assert.equal(controller.active, false)
  }
})

test('cancellation during preparation stops the pending transform', () => {
  const controller = new InteractionController()
  const calls = []
  class Edit extends TransformInteraction {
    calculate(value) { return value }
    apply() { calls.push('apply') }
  }
  controller.begin(new Edit({
    beforeFirstApply: () => controller.cancel(),
    commit() {}, cancel: () => calls.push('cancel')
  }))
  controller.update(1)
  assert.deepEqual(calls, ['cancel'])
})
