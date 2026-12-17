import test from 'node:test'
import assert from 'node:assert/strict'
import { Appearance, Fill, Stroke, Style } from 'palka/appearance'
import { Matrix } from 'palka/geometry'
import { ImagePaint, PatternPaint } from 'palka/paint'
import { RectGeometry } from 'palka/shapes'
import { Figure, Group, studioModel } from '../examples/studio/model.js'
import { encodeStudio, decodeStudio } from '../examples/studio/document.js'
import { encodeFigures, decodeFigures } from '../examples/studio/serialization.js'

const transform = new Matrix(-1,.2,.3,2,12,-5)
const photo = new ImagePaint({asset:'art',fit:'contain',position:{x:.3,y:.8},transform})
const tile = new PatternPaint({asset:'art',width:12.5,height:7,repeat:'repeat-y',space:'local',transform})
const remote = {id:'art',kind:'external',url:'https://example.test/a%20b.png?v=3#part'}
const box = new RectGeometry(100,50)
const json = value => JSON.parse(JSON.stringify(value))

function drawing() {
  const style = new Style(new Appearance([
    new Fill({id:'body',paint:photo}),new Stroke({id:'edge',paint:tile,width:3})
  ]),'art')
  const group = new Group('art')
  group.add(new Figure(box,style))
  return [group,new Figure(box,style),new Figure(box,tile)]
}

test('Studio: one external source across nodes, styles and paints survives failure, retry and eviction',async()=>{
  const file = json(await encodeStudio({nodes:drawing(),sources:[remote]}))
  assert.deepEqual(file.assets,[remote])
  file.records.reverse()
  let calls = 0, closed = 0
  const doc = decodeStudio(file,{loadExternal(source,signal) {
    assert.deepEqual(source,remote)
    assert.equal(signal.aborted,false)
    if (++calls === 1) throw Error('Offline')
    return {close(){ closed++ }}
  }})
  const [g,b,c] = doc.nodes
  assert.equal(g.children[0].shape.style,b.shape.style)
  assert.ok(photo.equals(b.appearance.get('body').paint))
  assert.ok(tile.equals(b.appearance.get('edge').paint))
  assert.ok(tile.equals(c.appearance.get('body').paint))
  assert.equal(doc.assets.size,1)
  assert.equal(doc.assets.get('art').state,'idle')
  assert.equal(calls,0)
  const pending = doc.assets.load('art')
  assert.equal(doc.assets.load('art'),pending)
  await assert.rejects(pending,/Offline/)
  assert.equal(doc.assets.get('art').state,'error')
  const saved = await encodeStudio(doc)
  assert.deepEqual(saved.assets,[remote])
  assert.equal(calls,1)
  const offline = decodeStudio(json(saved))
  await assert.rejects(offline.assets.load('art'),/disabled/)
  assert.deepEqual(await encodeStudio(offline),saved)
  await doc.assets.load('art')
  assert.equal(calls,2)
  assert.deepEqual(await encodeStudio(doc),saved)
  doc.assets.unload('art')
  assert.equal(closed,1)
  assert.deepEqual(await encodeStudio(doc),saved)
  doc.assets.dispose()
  offline.assets.dispose()
})

test('Studio: missing, undecodable and unused assets survive edits, Undo, Redo and another open',async()=>{
  const embedded = {id:'broken',kind:'embedded',mime:'image/png',base64:'!invalid!'}
  const other = {id:'unused',kind:'external',url:'../linked.png'}
  const doc = decodeStudio({...encodeFigures(drawing()),assets:[embedded,other]})
  await assert.rejects(doc.assets.load('broken'))
  await assert.rejects(doc.assets.load('art'),/Missing asset/)
  const model = studioModel(doc.nodes)
  const [g,b] = doc.nodes
  const linked = b.shape.style
  const save = ()=>encodeStudio({...doc,nodes:model.scene.root.children})
  const before = await save()
  assert.deepEqual(before.assets,[embedded,other,{id:'art',kind:'missing'}])
  model.selection.select(b)
  model.recolor(photo.with({asset:'broken'}),true)
  assert.equal(g.children[0].appearance.get('body').paint.asset,'broken')
  const after = await save()
  model.history.undo()
  assert.equal(model.history.canUndo,false)
  assert.deepEqual(await save(),before)
  model.history.redo()
  assert.deepEqual(await save(),after)
  model.recolor(tile)
  assert.equal(b.shape.style,null)
  model.history.undo()
  assert.equal(b.shape.style,linked)
  const next = decodeStudio(json(await save()))
  assert.deepEqual(await encodeStudio(next),after)
  assert.equal(next.nodes[1].appearance.get('body').paint.asset,'broken')
  assert.equal(next.assets.get('broken').state,'idle')
  model.scene.dispose()
  doc.assets.dispose()
  next.assets.dispose()
})

test('Studio: old files open without a manifest, invalid sources and paint options fail',async()=>{
  const old = decodeStudio(encodeFigures([new Figure(box,'#123')]))
  assert.equal(old.assets.size,0)
  old.assets.dispose()
  const file = encodeFigures(drawing())
  for (const assets of [null,[remote,remote],[{...remote,id:''}],[{...remote,url:42}]])
    assert.throws(()=>decodeStudio({...file,assets}),/asset/)
  await assert.rejects(encodeStudio({nodes:[],sources:[remote,remote]}),/Duplicate asset/)
  for (const [paint,field,value] of [[photo,'fit','bad'],[photo,'position',{x:2,y:0}],
      [tile,'width',0],[tile,'repeat','bad'],[tile,'asset','']]) {
    const graph = json(encodeFigures([new Figure(box,paint)]))
    graph.records[0].data.appearance[0].paint.data[field] = value
    assert.throws(()=>decodeFigures(graph))
  }
})
