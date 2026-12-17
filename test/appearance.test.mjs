import test from 'node:test'
import assert from 'node:assert/strict'
import { Appearance, AppearanceItem, Fill, Stroke } from 'palka/appearance'
import { Color } from 'palka/color'
import { History, Transaction } from 'palka/history'
import { EvaluationContext, PropertyAddress, Track } from 'palka/animation'
import { Property, ValueType } from 'palka/properties'

const fill = new Fill({id:'body', paint:'#f80'})
const edge = new Stroke({id:'edge', paint:'#fff', width:2, dash:[5,3]})
const base = new Appearance([fill,edge])

class Owner {
  appearance = base
  captureSnapshot() { return this.appearance }
  applySnapshot(value) { this.appearance = value }
}

test('caller-owned colors, dashes and input arrays stay independent from frozen values', () => {
  const color = new Color(10,20,30,.5)
  const dash = [1,2]
  const stroke = new Stroke({paint:color,dash,dashOffset:-1,cap:'square',join:'bevel'})
  const layer = new Fill({paint:color,rule:'evenodd',visible:false,opacity:0,blendMode:'multiply'})
  const items = [stroke,layer]
  const original = new Appearance(items)
  color.r = 255
  dash[0] = 7
  items.pop()
  assert.equal(original.items.length,2)
  assert.deepEqual(stroke.dash,[1,2])
  assert.equal(stroke.paint.color.r,10)
  assert.equal(layer.paint.color.r,10)
  assert.equal(layer.visible,false)
  assert.equal(layer.opacity,0)
  assert.equal(layer.blendMode,'multiply')
  assert.equal(layer.rule,'evenodd')
  assert.notEqual(stroke.id,layer.id)
  assert.ok(stroke instanceof AppearanceItem)
  assert.throws(() => { layer.paint.color.r = 255 },TypeError)
  assert.throws(() => { stroke.width = 3 },TypeError)
  assert.throws(() => stroke.dash.push(1),TypeError)
  assert.throws(() => original.items.reverse(),TypeError)
  assert.throws(() => { original.items = [] },TypeError)
})

test('insertion and final-index moves retain bottom-to-top order and unchanged item references', () => {
  const top = new Fill({id:'highlight',paint:'#fff',opacity:.25})
  const under = new Stroke({id:'under',paint:'#111',width:8})
  const next = base.append(top).insert(under,0).move('body',3)
  assert.deepEqual([...next],[under,edge,top,fill])
  assert.deepEqual([...next.move('body',0).remove('edge')],[fill,under,top])
  assert.deepEqual([...base],[fill,edge])
  assert.equal(next.get('missing'),undefined)
  assert.equal(next.get('edge'),edge)
  assert.equal(next.move('body',3),next)
  assert.equal(new Appearance().append(edge).remove('edge').items.length,0)
})

test('patches share paint, dashes and siblings and preserve identity for equivalent values', () => {
  const next = base.update('edge',{width:0,visible:false,opacity:.3})
  const stroke = next.get('edge')
  assert.equal(next.items[0],fill)
  assert.notEqual(stroke,edge)
  assert.equal(stroke.width,0)
  assert.equal(stroke.visible,false)
  assert.equal(stroke.opacity,.3)
  assert.equal(stroke.id,edge.id)
  assert.equal(stroke.paint,edge.paint)
  assert.equal(stroke.dash,edge.dash)
  assert.equal(edge.width,2)
  assert.ok(Object.isFrozen(next.items) && Object.isFrozen(next))
  assert.equal(next.update('edge',{width:0,dash:[5,3],paint:new Color('#fff')}),next)
  assert.equal(base.update('body',{paint:'#ff8800',visible:true}),base)
  assert.equal(base.replace(edge),base)
  assert.equal(base.replace(new Stroke({...edge})),base)
  assert.equal(base.replace(new Fill({...fill})),base)
  assert.equal(edge.with({}),edge)
  assert.equal(base.replace(fill.with({rule:'evenodd'})).get('body').rule,'evenodd')
})

test('invalid input, duplicate IDs and inappropriate edits fail without changing the stack', () => {
  assert.throws(() => new Appearance([fill,fill]),/Duplicate/)
  assert.throws(() => base.append(edge),/Duplicate/)
  assert.throws(() => base.insert(fill,-1),RangeError)
  assert.throws(() => base.move('edge',2),RangeError)
  assert.throws(() => base.move('body',.5),RangeError)
  assert.throws(() => base.remove('absent'),/Unknown/)
  assert.throws(() => base.update('absent',{}),/Unknown/)
  assert.throws(() => base.replace(new Stroke({id:'body',paint:'#000'})),/identity/)
  assert.throws(() => new Fill({id:' ',paint:'#fff'}),TypeError)
  for (const patch of [{id:'other'},{kind:'other'},{width:1},{rule:'bad'},{opacity:2},{visible:0},
    {paint:undefined},{paint:'garbage'},{blendMode:''}]) assert.throws(() => base.update('body',patch))
  for (const patch of [{width:-1},{width:NaN},{dash:[0,-2]},{dashOffset:Infinity},{opacity:-1},
    {cap:'bad'},{join:'bad'},{miterLimit:0},{rule:'evenodd'}]) assert.throws(() => edge.with(patch))
  assert.deepEqual([...base],[fill,edge])
})

test('custom operations have the same ordering and identity contract', () => {
  class Grain extends AppearanceItem {
    kind = 'grain'
    constructor(amount) {
      super({id:'texture'})
      this.amount = amount
      Object.freeze(this)
    }
  }
  const grain = new Grain(.4)
  const before = base.insert(grain,1)
  const after = before.replace(new Grain(.7))
  assert.equal(after.items[1].amount,.7)
  assert.equal(before.get('texture'),grain)
  assert.equal(after.get('edge'),edge)
  assert.throws(() => before.update('texture',{opacity:.2}),/replace/)
  assert.throws(() => before.replace({...grain}),/frozen/)
  assert.throws(() => base.append({...grain}),/frozen/)
})

test('one transaction restores exact snapshots across a mixed selection, including order and IDs', () => {
  const a = new Owner(), b = new Owner(), untouched = new Owner()
  const history = new History(), tx = new Transaction()
  tx.begin([a,b])
  for (const width of [4,7,10]) {
    a.appearance = tx.initialSnapshot(a).update('edge',{width})
    b.appearance = tx.initialSnapshot(b).move('edge',0).update('body',{opacity:width/10})
  }
  tx.commit(history)
  const afterA = a.appearance, afterB = b.appearance
  assert.equal(afterA.get('edge').width,10)
  assert.equal(afterB.items[0],edge)
  assert.equal(untouched.appearance,base)
  assert.ok(history.undo())
  assert.equal(history.canUndo,false)
  assert.equal(a.appearance,base)
  assert.equal(b.appearance,base)
  assert.ok(history.redo())
  assert.equal(a.appearance,afterA)
  assert.equal(b.appearance,afterB)
})

test('cancel, returning to the start and a failed edit leave no history entries', () => {
  const owner = new Owner(), tx = new Transaction(), history = new History()
  tx.begin([owner])
  owner.appearance = base.remove('body')
  tx.cancel()
  assert.equal(owner.appearance,base)
  tx.run(history,[owner],() => {
    owner.appearance = base.update('edge',{width:9}).update('edge',{width:2})
  })
  assert.equal(history.canUndo,false)
  const previous = owner.appearance
  assert.throws(() => tx.run(history,[owner],() => {
    owner.appearance = base.remove('edge')
    owner.appearance = owner.appearance.update('edge',{width:1})
  }),/Unknown/)
  assert.equal(owner.appearance,previous)
  assert.equal(history.canUndo,false)
})

test('one linked owner changes both consumers without changing a local copy', () => {
  const style = new Owner(), local = new Owner()
  const consumers = [{style},{style}]
  const history = new History()
  new Transaction().run(history,[style],() => {
    style.appearance = style.appearance.update('body',{paint:'#000'})
  })
  assert.equal(consumers[0].style.appearance,consumers[1].style.appearance)
  assert.notEqual(style.appearance,local.appearance)
  history.undo()
  assert.equal(style.appearance,base)
  history.redo()
  assert.equal(consumers[1].style.appearance.get('body').paint.color.r,0)
  assert.equal(local.appearance,base)
})

test('an animated stroke stays addressable across moves, with independent frame and owner values', () => {
  const width = new Property('width',ValueType.number,stroke=>stroke.width)
  const address = id => new PropertyAddress(id,width,{path:['appearance',edge.id]})
  const track = new Track(address('a'),[{time:0,value:1},{time:1,value:9}])
  const frame = new EvaluationContext(.25,[track])
  const moved = base.move('edge',0).get('edge')
  assert.equal(frame.at(.75).read(address('a'),moved),7)
  assert.equal(frame.read(address('a'),moved),3)
  assert.equal(frame.read(address('b'),moved),2)
  assert.equal(moved,edge)
  assert.equal(edge.width,2)
})

test('partial edits retain every unedited property, including zero and false', () => {
  const values = {
    visible:false, opacity:0, blendMode:'multiply', width:0, cap:'round', join:'bevel',
    miterLimit:3, dash:[4,2], dashOffset:-2, paint:'#123456'
  }
  const stroke = edge.with(values)
  assert.deepEqual(stroke,new Stroke({id:edge.id,...values}))
  assert.deepEqual(stroke.with({width:8}),new Stroke({id:edge.id,...values,width:8}))
  const fillPatch = {paint:'#abc',opacity:0,visible:false,blendMode:'screen',rule:'evenodd'}
  const body = fill.with(fillPatch)
  assert.deepEqual(body,new Fill({id:fill.id,...fillPatch}))
  assert.deepEqual(body.with({visible:true}),new Fill({id:fill.id,...fillPatch,visible:true}))
  assert.throws(() => body.with({opacity:null}),TypeError)
})
