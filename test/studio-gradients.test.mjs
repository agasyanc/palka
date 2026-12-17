import test from 'node:test'
import assert from 'node:assert/strict'
import { Appearance, Fill, Stroke, Style } from 'palka/appearance'
import { Color } from 'palka/color'
import { Matrix, Point } from 'palka/geometry'
import { LinearGradient, RadialGradient, ConicGradient, paintTransform } from 'palka/paint'
import { RectGeometry, EllipseGeometry } from 'palka/shapes'
import { Figure, Group, studioModel } from '../examples/studio/model.js'
import { encodeFigures, decodeFigures } from '../examples/studio/serialization.js'

const stops = [
  {id:'end',offset:1,color:'#00f'},
  {id:'left',offset:.35,color:new Color(1.25,28,133,.375)},
  {id:'right',offset:.35,color:'#f008'},
  {id:'start',offset:0,color:'#0000'}
]
const transform = new Matrix(-1.5,.4,.17,2,10,-8)
const paints = [
  new LinearGradient({stops,transform,start:{x:-.25,y:0},end:{x:.5,y:1}}),
  new RadialGradient({stops,transform,space:'local',center:{x:10,y:15},focal:{x:8,y:9},radius:12.5}),
  new ConicGradient({stops,transform,center:{x:.4,y:.75},angle:-7.35})
]
const box = new RectGeometry(40,20)
const json = nodes => JSON.parse(JSON.stringify(encodeFigures(nodes)))

for (const paint of paints) {
  test('Studio: '+paint.kind+' fill and stroke keep author order, local IDs and paint coordinates',()=>{
    const source = new Figure(box,new Appearance([
      new Fill({id:'body',paint,opacity:.6}),
      new Stroke({id:'edge',paint,width:3,dash:[1,3]})
    ]))
    source.applySnapshot({position:new Point(10,25),scale:new Point(2,-1),rotation:.45,shear:.3})
    source.updateWorldMatrix()
    const file = json([source])
    assert.equal(file.records.length,1)
    const [copy] = decodeFigures(file)
    copy.updateWorldMatrix()
    assert.deepEqual(json([copy]),file)
    for (const item of copy.appearance.items) {
      const restored = item.paint
      assert.ok(paint.equals(restored))
      assert.deepEqual(restored.stops.map(s=>s.id),['end','left','right','start'])
      assert.deepEqual(restored.orderedStops().map(s=>s.id),['start','left','right','end'])
      assert.equal(restored.getStop('left').color.alpha,.375)
      assert.deepEqual(paintTransform(restored,copy.bbox,copy.worldMatrix),
        paintTransform(paint,source.bbox,source.worldMatrix))
    }
  })

  test('Studio: '+paint.kind+' linked stop edit, local override, Undo/Redo and reopen',()=>{
    const style = new Style(new Appearance([new Fill({id:'body',paint})]),'sunset')
    const group = new Group()
    group.add(new Figure(box,style))
    const file = json([group,new Figure(new EllipseGeometry(30,40),style)])
    file.records.reverse()
    const roots = decodeFigures(file)
    const [a,b] = [roots[0].children[0],roots[1]]
    const model = studioModel(roots)
    const {history,selection} = model
    const linked = a.shape.style
    assert.equal(linked,b.shape.style)
    assert.notEqual(linked,style)
    assert.equal(linked.id,'sunset')
    selection.select(b)
    const before = b.appearance.get('body').paint
    const edited = before.updateStop('left',{offset:.8,color:'#ff0'})
    model.recolor(edited,true)
    assert.equal(a.appearance.get('body').paint,edited)
    history.undo()
    assert.equal(history.canUndo,false)
    assert.equal(a.appearance.get('body').paint,before)
    history.redo()
    assert.equal(b.appearance.get('body').paint,edited)
    model.recolor('#123456')
    assert.equal(b.shape.style,null)
    assert.equal(a.appearance.get('body').paint,edited)
    history.undo()
    assert.equal(b.shape.style,linked)
    const [parent,other] = decodeFigures(json(roots))
    assert.equal(parent.children[0].shape.style,other.shape.style)
    assert.ok(edited.equals(other.appearance.get('body').paint))
    history.redo()
    assert.equal(b.shape.style,null)
    model.scene.dispose()
  })
}

test('Studio: solid v1 stays inline and malformed gradient data fails explicitly',()=>{
  const solid = json([new Figure(box,'#123456')])
  const fill = solid.records[0].data.appearance[0]
  assert.deepEqual(fill.color,[18,52,86,1])
  assert.equal('paint' in fill,false)
  assert.deepEqual(json(decodeFigures(solid)),solid)
  function bad(edit,error,paint=paints[0]) {
    const file = json([new Figure(box,paint)])
    const item = file.records[0].data.appearance[0]
    edit(item.paint.data,item)
    assert.throws(()=>decodeFigures(file),error)
  }
  bad(d=>delete d.stops[0].id,/Missing stop ID/)
  bad(d=>d.stops[1].id='end',/Duplicate stop ID/)
  bad(d=>d.stops[1].offset=2,/Invalid stop offset/)
  bad(d=>d.stops[1].color.pop(),/numeric tuple/)
  bad(d=>d.transform.fill(0),/transform matrix/)
  bad(d=>d.transform.pop(),/numeric tuple/)
  bad(d=>d.space='world',/Invalid paint space/)
  bad(d=>delete d.focal,/Missing gradient field/,paints[1])
  bad(d=>d.radius=-1,/Invalid radius/,paints[1])
  bad(d=>d.angle=null,/Invalid angle/,paints[2])
  bad((d,item)=>item.color=fill.color,/one paint source/)
  bad((d,item)=>item.paint.type='studio.group',/Unsupported paint/)
  bad((d,item)=>item.paint.version=2,/Unknown studio.linear version/)
})
