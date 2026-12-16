import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Curve, Interpolator, PropertyAddress, Track } from 'palka/animation'
import { editSpatialHandle, editTemporalHandle } from 'palka/animation-handles'
import { Point } from 'palka/geometry'
import { History } from 'palka/history'
import { InteractionController } from 'palka/interaction'
import { KeyframeEditor } from 'palka/keyframes'
import { Motion } from 'palka/motion'
import { Property, ValueType } from 'palka/properties'

const position = new PropertyAddress('item', new Property('position',new ValueType('point'),item => item.position))
const opacity = new PropertyAddress('item', new Property('opacity',ValueType.number,item => item.opacity))
const arc = Motion.cubic(new Point(30,60),new Point(-30,60),{parameterization:'parameter'})
const path = new Track(position,[
  {time:0,value:new Point(),curve:Curve.easeInOut},
  {time:2,value:new Point(100,0)}
],arc).insertKey(1)
const fade = new Track(opacity,[
  {time:0,value:0,curve:Curve.bezier(.1,.2,.7,.9)},
  {time:1,value:.4,curve:Curve.bezier(.3,.2,.7,1)},
  {time:4,value:1}
])

function setup(track) {
  const history = new History()
  const editor = new KeyframeEditor(history,[track])
  editor.seek(.5)
  const controller = new InteractionController()
  return {history,editor,controller}
}

for (const [label,edit,track,input] of [
  ['spatial',editSpatialHandle,path,new Point(10,25)],
  ['temporal',editTemporalHandle,fade,new Point(.25,.5)]
]) {
  test(label+' mirrored drag previews both intervals, cancels and commits as one command',()=>{
    const {editor,history,controller} = setup(track)
    const address = track.address
    const saved = editor.frame()
    const events = []
    for (const e of ['preview','change']) editor.watch(e,()=>events.push(e))
    const begin = () => controller.begin(edit(editor,address,1,'outgoing','mirrored'))
    begin()
    controller.update(input)
    const preview = editor.previewTrack(address)
    assert.equal(editor.track(address),track)
    assert.deepEqual([...editor.tracks],[track])
    assert.equal(history.canUndo,false)
    assert.equal(edit(editor,address,1,'incoming'),null)
    assert.equal(editor.insertKey(address),false)
    for (const t of [.5,1.5]) {
      assert.notDeepEqual(preview.sample(t),track.sample(t))
      assert.deepEqual(editor.frame().at(t).read(address,{}),preview.sample(t))
      assert.deepEqual(saved.at(t).read(address,{}),track.sample(t))
    }
    const [a,b] = preview.keys
    if (label==='spatial') {
      assert.deepEqual(a.interpolator.incoming,new Point(-10,-25))
      assert.deepEqual(b.interpolator.outgoing,input)
      assert.equal(a.interpolator.parameterization,'parameter')
      assert.equal(a.curve,track.keys[0].curve)
      assert.deepEqual(b.interpolator.incoming,track.keys[1].interpolator.incoming)
    } else {
      assert.deepEqual(a.curve.controls,[.1,.2,.75,.5])
      assert.deepEqual(b.curve.controls,[.25,.5,.7,1])
    }
    controller.cancel()
    assert.equal(editor.previewTrack(address),track)
    assert.deepEqual(editor.read(address,{}),track.sample(.5))
    assert.equal(history.canUndo,false)
    begin()
    controller.update(new Point(.15,.15))
    controller.update(input)
    const next = editor.previewTrack(address)
    assert.deepEqual(next.sample(.5),preview.sample(.5))
    controller.commit()
    assert.deepEqual(events,['preview','preview','preview','preview','change'])
    assert.equal(editor.track(address),next)
    history.undo()
    assert.equal(editor.track(address),track)
    assert.equal(history.canUndo,false)
    history.redo()
    assert.equal(editor.track(address),next)
  })
}

test('free and aligned edits use the original pair and can return to the start',()=>{
  const {editor,controller,history} = setup(path)
  controller.begin(editSpatialHandle(editor,position,1,'incoming'))
  controller.update(new Point(-30,35))
  assert.equal(editor.previewTrack(position).keys[1].interpolator,path.keys[1].interpolator)
  controller.cancel()
  controller.begin(editSpatialHandle(editor,position,1,'incoming','aligned'))
  controller.update(new Point(0,-10))
  const radius = path.keys[1].interpolator.outgoing.length()
  assert.deepEqual(editor.previewTrack(position).keys[1].interpolator.outgoing,new Point(0,radius))
  controller.update(path.keys[0].interpolator.incoming)
  controller.commit()
  assert.equal(history.canUndo,false)
  assert.equal(editor.previewTrack(position),path)
})

test('temporal edits clamp time, allow overshoot and shorten long aligned handles along their ray',()=>{
  const {editor,controller} = setup(fade)
  controller.begin(editTemporalHandle(editor,opacity,1,'incoming'))
  controller.update(new Point(-3,1.5))
  assert.deepEqual(editor.previewTrack(opacity).keys[0].curve.controls,[.1,.2,0,2.5])
  assert.equal(editor.previewTrack(opacity).keys[1].curve,fade.keys[1].curve)
  controller.commit()
  controller.begin(editTemporalHandle(editor,opacity,1,'outgoing','aligned'))
  controller.update(new Point(.5,.25))
  assert.deepEqual(editor.previewTrack(opacity).keys[0].curve.controls,[.1,.2,0,.5])
  controller.cancel()
  const line = new Track(opacity,[{time:0,value:0},{time:1,value:1}])
  const linear = setup(line)
  controller.begin(editTemporalHandle(linear.editor,opacity,0,'outgoing'))
  controller.update(new Point(.2,1.4))
  controller.commit()
  assert.deepEqual(linear.editor.track(opacity).keys[0].curve.controls,[.2,1.4,2/3,2/3])
})

test('missing sides, holds, opaque easing and restricted domains never cause partial linked edits',()=>{
  const {editor} = setup(path)
  assert.equal(editSpatialHandle(editor,position,0,'incoming'),null)
  assert.equal(editSpatialHandle(editor,position,0,'outgoing','aligned'),null)
  assert.equal(editTemporalHandle(editor,position,2,'outgoing'),null)
  assert.equal(editTemporalHandle(editor,position,.25,'incoming'),null)
  assert.equal(editTemporalHandle(editor,opacity,1,'incoming'),null)
  for (const first of [{interpolator:Interpolator.step()},{curve:t=>t*t}]) {
    const {editor} = setup(new Track(opacity,[{...fade.keys[0],...first},...fade.keys.slice(1)]))
    assert.equal(editTemporalHandle(editor,opacity,1,'outgoing','mirrored'),null)
    assert.ok(editTemporalHandle(editor,opacity,1,'outgoing'))
  }
  const restricted = new Track(position,[{time:0,value:new Point(),curve:t=>t*t},
    {time:2,value:new Point(100,0)}],arc).insertKey(1)
  assert.equal(editSpatialHandle(setup(restricted).editor,position,1,'incoming'),null)
})

test('seek, invalid input and a wrong replacement address discard stale previews',()=>{
  const {editor,controller,history} = setup(path)
  const begin = () => controller.begin(editSpatialHandle(editor,position,1,'outgoing'))
  begin()
  controller.update(new Point(10,20))
  editor.seek(1)
  controller.commit()
  begin()
  controller.update(new Point(10,20))
  assert.throws(()=>controller.update(new Point(NaN,1)),RangeError)
  controller.begin(editor.editTrack(position,()=>fade))
  assert.throws(()=>controller.update(1),/same track address/)
  assert.equal(editor.previewTrack(position),path)
  assert.equal(history.canUndo,false)
})
