import test from 'node:test'
import assert from 'node:assert/strict'
import { MoveTool } from 'palka/tools'

function setup() {
  const tool = new MoveTool()
  const selection = {
    items: ['a','b'],
    isSelected(id) { return this.items.includes(id) },
    select(ids) { this.items = [ids].flat() },
    deselect(id) { this.items = this.items.filter(x => x !== id) }
  }
  return { tool, selection }
}

test('select before creating the edit, apply release once and latch drag before commit', () => {
  const {tool, selection} = setup()
  const log = []
  tool.pointerdown(2, {selection:{selection, target:'a', mode:'toggle'}, create(start) {
    return {
      dragging:false,
      begin() { log.push('begin') },
      update(x) { this.dragging ||= Math.abs(x-start)>3; log.push(x) },
      commit() { this.dragging = false; log.push('commit') },
      cancel() { assert.fail() }
    }
  }})
  assert.throws(() => tool.pointerdown(3, {}))
  tool.pointerdrag(8)
  assert.equal(tool.lastInput, 8)
  assert.deepEqual(tool.pointerup(2), {dragged:true})
  assert.deepEqual(selection.items,['a','b'])
  assert.deepEqual(log,['begin',8,2,'commit'])
  assert.equal(tool.pointerup(),null)
  assert.equal(tool.lastInput,null)
  tool.pointerdown(0, {selection:{selection, target:'b', mode:'toggle'}})
  tool.pointerup()
  assert.deepEqual(selection.items,['a'])
})

for (const stage of ['create','begin','update','commit','cancel','deactivate']) {
  test('restore selection and release gesture on '+stage, () => {
    const {tool, selection} = setup()
    const fail = name => { if (name === stage) throw Error(stage) }
    const run = () => {
      tool.pointerdown(0,{selection:{selection,target:'c'}, create() {
        assert.deepEqual(selection.items,['c'])
        fail('create')
        return {
          begin(){ fail('begin') }, update(){ fail('update') }, commit(){ fail('commit') },
          cancel(){ assert.deepEqual(selection.items,['c']); fail('cancel') }
        }
      }})
      if (stage === 'cancel') tool.cancel()
      else if (stage === 'deactivate') tool.deactivate()
      else tool.pointerup(1)
    }
    if (stage === 'deactivate') run()
    else assert.throws(run,new RegExp(stage))
    assert.deepEqual(selection.items,['a','b'])
    assert.equal(tool.cancel(),false)
    assert.equal(tool.current,null)
  })
}

test('a final update can replace the gesture without committing its replacement', () => {
  const tool = new MoveTool()
  tool.pointerdown(0,{create:()=>({
    update(){ tool.cancel(); tool.pointerdown(7,{}) },
    commit(){ assert.fail() }, cancel(){}
  })})
  assert.equal(tool.pointerup(3),null)
  assert.equal(tool.lastInput,7)
  assert.deepEqual(tool.pointerup(undefined,true),{dragged:true})
})
