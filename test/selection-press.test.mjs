import test from 'node:test'
import assert from 'node:assert/strict'
import { Selection, SelectionPress } from 'palka/selection'
import { TranslateInteraction } from 'palka/transform'
import { Point } from 'palka/geometry'

const a = { id: 1 }, b = { id: 2 }

test('a Shift press removes on click, never after crossing the threshold and returning', () => {
  for (const [distance, removed] of [[0,true], [1,true], [3,true], [4,false]]) {
    const selection = new Selection()
    selection.select([a,b])
    const press = new SelectionPress({selection, target:b, mode:'toggle'})
    press.begin()
    assert.deepEqual(selection.items,[a,b])
    const drag = new TranslateInteraction({ start:new Point(0,0), apply(){}, commit(){}, cancel(){} })
    drag.begin()
    drag.update({pointer:new Point(distance,0)})
    drag.update({pointer:new Point(0,0)})
    press.finish({dragged:drag.dragging})
    drag.commit()
    assert.deepEqual(selection.items, removed ? [a] : [a,b])
  }
})

test('temporary additions and replacement restore the original selection, even after a late release', () => {
  for (const mode of ['toggle','add','replace']) {
    const selection = new Selection()
    selection.select(a)
    const press = new SelectionPress({selection, target:b, mode})
    press.begin()
    assert.deepEqual(selection.items,mode === 'replace' ? [b] : [a,b])
    press.cancel()
    press.finish({dragged:false})
    assert.deepEqual(selection.items,[a])
    press.begin()
    press.finish({dragged:true})
    press.cancel()
    assert.equal(selection.isSelected(b),true)
  }
})

test('preserveGroup defers narrowing until click, including stable numeric IDs', () => {
  let ids = [0,1]
  const selection = {
    get items() { throw new Error('deferred presses must not read or copy the group') },
    isSelected: id => ids.includes(id),
    select: id => { ids = [id] },
    deselect: id => { ids = ids.filter(i => i !== id) }
  }
  const press = new SelectionPress({selection,target:0,preserveGroup:true})
  press.begin()
  press.finish({dragged:true})
  assert.deepEqual(ids,[0,1])
  press.begin()
  press.finish({dragged:false})
  assert.deepEqual(ids,[0])
  for (const target of [1,0]) {
    const remove = new SelectionPress({selection,target,mode:'subtract'})
    remove.begin()
    remove.finish({dragged:false})
    assert.deepEqual(ids,target ? [0] : [])
  }
})

test('delegates membership and removal to the editor, including virtual segment targets', () => {
  const edge = {}
  class Edges extends Selection {
    expand(item) { return item === edge ? [a,b] : [item] }
    isSelected(item) { return item === edge ? super.isSelected(a) && super.isSelected(b) : super.isSelected(item) }
  }
  const selection = new Edges()
  selection.select(edge)
  const press = new SelectionPress({selection,target:edge,mode:'toggle'})
  press.begin()
  press.cancel()
  press.finish({dragged:false})
  assert.deepEqual(selection.items,[a,b])
  press.begin()
  press.finish({dragged:false})
  assert.deepEqual(selection.items,[])
})
