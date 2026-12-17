import test from 'node:test'
import assert from 'node:assert/strict'
import { Point } from 'palka/geometry'
import { InteractionController } from 'palka/interaction'
import { PaintModel, GradientGizmo, paintDrag, previewTrack } from '../examples/paint.js'

const box = {x:0,y:0,width:500,height:300}
const controls = model=>new GradientGizmo(model.paint,box,model.selected)
const rail = (g,p)=>new Point(18+p*g.width,g.y)
function press(model,g,point) {
  const interaction = new InteractionController()
  const hit = g.hitTest({point,tolerance:15,zoom:1})
  interaction.begin(paintDrag(model,g,hit,point))
  return interaction
}

test('Paint: insert and drag across neighbors, cancel and commit as one gesture',()=>{
  const model = new PaintModel()
  const original = model.captureSnapshot()
  const g = controls(model)
  const drag = press(model,g,rail(g,.5))
  assert.equal(model.stop.color,original.paint.getStop(original.selected).color)
  drag.update(rail(g,.9))
  drag.cancel()
  assert.equal(model.paint,original.paint)
  assert.equal(model.selected,original.selected)
  assert.equal(model.history.canUndo,false)
  const again = press(model,g,rail(g,.5))
  const id = model.selected
  again.update(rail(g,.1))
  again.update(rail(g,2))
  again.commit()
  const after = model.paint
  assert.equal(model.stop.offset,1)
  assert.equal(model.selected,id)
  model.history.undo()
  assert.equal(model.paint,original.paint)
  assert.equal(model.history.canUndo,false)
  model.history.redo()
  assert.equal(model.paint,after)
  assert.equal(model.selected,id)
})

test('Paint: coincident stops honor selection, preserve the grab offset and allow returning to origin',()=>{
  const model = new PaintModel()
  model.selected = 's1'
  model.update({offset:.68})
  const g = controls(model)
  const point = rail(g,.68).add(new Point(4,2))
  const base = model.paint
  const drag = press(model,g,point)
  assert.equal(model.selected,'s1')
  drag.update(point.add(new Point(g.width*.1,0)))
  assert.ok(Math.abs(model.stop.offset-.78)<1e-10)
  assert.equal(model.paint.getStop('s2'),base.getStop('s2'))
  drag.update(point)
  drag.commit()
  assert.equal(model.paint,base)
  model.history.undo()
  assert.equal(model.history.canUndo,false)
  model.remove()
  model.remove()
  model.remove()
  assert.equal(model.paint.stops.length,2)
  assert.ok(model.stop)
})

test('Paint: handles edit linear endpoints, radial radius and conic angle with reversible previews',()=>{
  for (const kind of ['linear','radial','conic']) {
    const model = new PaintModel()
    model.switchTo(kind)
    const base = model.paint
    const g = controls(model)
    const [a,b] = g.handles
    const origin = press(model,g,a.position)
    origin.update(new Point(190,130))
    assert.notEqual(model.paint,base)
    origin.cancel()
    assert.equal(model.paint,base)
    const extent = press(model,g,b.position)
    extent.update(new Point(320,250))
    extent.commit()
    assert.equal(model.paint.getStop('s1'),base.getStop('s1'))
    if (kind==='linear') assert.equal(model.paint.end.x,.64)
    if (kind==='radial') assert.equal(model.paint.radius,1/3)
    if (kind==='conic') assert.equal(model.paint.angle,Math.PI/4)
    const next = model.paint
    model.history.undo()
    assert.equal(model.paint,base)
    model.history.redo()
    assert.equal(model.paint,next)
  }
})

test('Paint: selected track loops, crosses neighbors and leaves base and redo intact',()=>{
  const model = new PaintModel()
  model.update({color:'#fff'})
  model.history.undo()
  const base = model.paint
  const sample = previewTrack(base,'s2')
  const later = sample(2)
  assert.equal(later.getStop('s2').offset,.12)
  assert.equal(later.orderedStops()[1].id,'s2')
  assert.equal(sample(0),base)
  assert.equal(sample(4),base)
  assert.deepEqual(sample(1),sample(3))
  assert.equal(model.paint,base)
  assert.ok(model.history.canRedo)
})
