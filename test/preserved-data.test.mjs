import test from 'node:test'
import assert from 'node:assert/strict'
import { PreservedData, Serializer, UnsupportedRecordError } from 'palka/serialization'
import { RectGeometry } from 'palka/shapes'
import { LinearGradient } from 'palka/paint'
import { Appearance, Fill, Style } from 'palka/appearance'
import { Figure, Group, studioModel } from '../examples/studio/model.js'
import { encodeStudio, decodeStudio } from '../examples/studio/document.js'

const json = value => JSON.parse(JSON.stringify(value))
const box = new RectGeometry(12,10)
const figure = (id,source='#abc') => new Figure(box,source,0,0,id)
const record = (file,id) => file.records.find(r=>r.id===id)

test('PreservedData: ownership, immutable replacement, deletion, ID scopes and detached unknown values',()=>{
  const known = {title:'A',records:[{space:'style',id:'a',data:{x:1}},{space:'node',id:'a',data:{x:2}}]}
  const raw = json(known)
  raw.records[0].data.extra = {v:3}
  raw.records[1].data.extra = {v:4}
  raw.records.push({space:'plugin',id:'a',data:[1,2]})
  raw.color = 'old'
  const extras = new PreservedData(raw,known)
  raw.records[0].data.extra.v = 7
  const updated = {color:'new',records:[{space:'node',id:'a',data:{x:5}},known.records[0]]}
  const out = extras.apply(updated)
  assert.deepEqual(out,{color:'new',records:[
    {space:'node',id:'a',data:{x:5,extra:{v:4}}},
    {space:'style',id:'a',data:{x:1,extra:{v:3}}},
    {space:'plugin',id:'a',data:[1,2]}
  ]})
  out.records[2].data.pop()
  assert.deepEqual(extras.apply({records:[]}),{color:'old',records:[raw.records[2]]})
  assert.throws(()=>extras.apply(raw),/Conflicting preserved ID/)
  assert.equal(new PreservedData(known,known).empty,true)
  const special = JSON.parse('{"__proto__":{"custom":true},"constructor":"name"}')
  const result = new PreservedData(special,{}).apply({})
  assert.deepEqual(result,special)
  assert.equal(result.custom,undefined)
})

test('unsupported schemas are distinguishable from invalid data and can be reopened by a plugin',async()=>{
  const file = await encodeStudio({nodes:[figure('back'),figure('front')]})
  const custom = {space:'node',id:'stamp',type:'plugin.stamp',version:2,data:{label:'Hello',flags:[1,2]}}
  file.records.unshift(custom)
  file.roots.splice(1,0,{space:'node',id:'stamp',hint:true})
  file.records.push({space:'plugin',id:'extra',type:'owner.data',version:9,data:[42]})
  const doc = decodeStudio(file)
  assert.deepEqual(doc.nodes.map(n=>n.id),['back','front'])
  assert.equal(doc.issues[0].type,'plugin.stamp')
  assert.throws(()=>decodeStudio(file,{strict:true}),UnsupportedRecordError)
  const m = studioModel(doc.nodes)
  m.selection.select(doc.nodes[1])
  m.recolor('#123456')
  const save = ()=>encodeStudio({...doc,nodes:m.scene.root.children})
  const out = json(await save())
  assert.deepEqual(out.roots,file.roots)
  assert.deepEqual(record(out,'stamp'),custom)
  assert.deepEqual(record(out,'extra'),record(file,'extra'))
  const again = decodeStudio(out)
  assert.equal(again.nodes[1].color,'#123456')
  assert.deepEqual(await encodeStudio(again),out)
  m.history.undo()
  assert.deepEqual(await save(),file)
  m.history.redo()
  assert.deepEqual(await save(),out)
  class Stamp { constructor(label) { this.label = label } }
  const io = new Serializer()
  io.register(Stamp,{type:'plugin.stamp',version:2,encode:s=>s.label,decode:d=>new Stamp(d.label)})
  assert.equal(io.decode(record(out,'stamp'),Stamp).label,'Hello')
  assert.throws(()=>io.decode({...custom,version:0}),TypeError)
  m.scene.dispose()
  doc.assets.dispose()
  again.assets.dispose()
})

test('Studio: unknown fields follow stops, path vertices and asset IDs while known edits win',async()=>{
  const gradient = new LinearGradient({start:{x:0,y:0},end:{x:1,y:1},stops:[
    {id:'a',color:'#f00',offset:0},{id:'b',color:'#fff',offset:1}
  ]})
  const n = new Figure(box.toPath(),gradient)
  const file = json(await encodeStudio({nodes:[n],sources:[{id:'img',kind:'external',url:'./a.png'}]}))
  file.version = 1
  file.plugin = {canvas:{hints:['a']}}
  file.assets[0].license = 'demo'
  file.roots[0].badge = 'x'
  const row = file.records[0]
  row.private = true
  row.data.layout = {column:3}
  const fill = row.data.appearance[0]
  fill.effect = 'overlay'
  fill.paint.data.stops[0].ease = [.3,.4]
  row.data.path.data.vertices[2].pressure = .6
  const doc = decodeStudio(file)
  const m = studioModel(doc.nodes)
  m.selection.select(doc.nodes[0])
  m.recolor(gradient.with({stops:[...gradient.stops].reverse()}).updateStop('a',{offset:.3}))
  const out = await encodeStudio(doc)
  const edited = out.records[0].data.appearance[0]
  assert.deepEqual(edited.paint.data.stops[1].ease,[.3,.4])
  assert.equal(edited.paint.data.stops[0].ease,undefined)
  assert.equal(edited.paint.data.stops[1].offset,.3)
  assert.equal(edited.effect,'overlay')
  assert.equal(out.records[0].data.path.data.vertices[2].pressure,.6)
  assert.deepEqual(out.assets,file.assets)
  assert.deepEqual(out.plugin,file.plugin)
  m.recolor('#abcdef')
  assert.equal('paint' in (await encodeStudio(doc)).records[0].data.appearance[0],false)
  m.history.undo()
  m.history.undo()
  assert.deepEqual(json(await encodeStudio(doc)),json(file))
  m.scene.dispose()
  doc.assets.dispose()
})

test('Studio: unknown dependencies stay opaque, including future versions and detached shared styles',async()=>{
  const style = new Style(new Appearance([new Fill({id:'body',paint:'#abc'})]),'link')
  const branch = new Group('branch')
  branch.add(figure('leaf',style))
  branch.add(figure('unsupported'))
  const original = await encodeStudio({nodes:[branch,figure('editable',style)]})
  for (const edit of [
    r=>r.version++,
    r=>r.type='plugin.shape',
    r=>r.data.kind='plugin.geometry',
    r=>r.data.appearance[0].kind='plugin.effect',
    r=>r.data.appearance[0]={id:'body',kind:'fill',paint:{type:'plugin.paint',version:1,data:42}},
    r=>r.data.appearance[0]={id:'body',kind:'fill',paint:{type:'studio.linear',version:12,data:{}}}
  ]) {
    const file = json(original)
    edit(record(file,'unsupported'))
    const doc = decodeStudio(file)
    assert.deepEqual(doc.issues.map(i=>i.id),['branch'])
    assert.deepEqual(doc.nodes.map(n=>n.id),['editable'])
    const m = studioModel(doc.nodes)
    m.selection.select(doc.nodes[0])
    m.detach()
    const out = await encodeStudio(doc)
    for (const id of ['leaf','branch','unsupported','link']) assert.deepEqual(record(out,id),record(file,id))
    assert.deepEqual(out.roots,file.roots)
    assert.ok(record(out,'editable').data.appearance)
    m.scene.dispose()
    doc.assets.dispose()
  }
  record(original,'editable').data.transform = [1]
  assert.throws(()=>decodeStudio(original),/numeric tuple/)
})

test('Studio: unknown asset never calls the loader and a future document only exports its original',async()=>{
  const file = await encodeStudio({nodes:[figure('a')]})
  file.assets = [{id:'special',kind:'plugin.texture',settings:{time:42}}]
  file.assets.push({id:'later',kind:'external',version:3,url:'./other',pluginData:true})
  const doc = decodeStudio(file,{loadExternal:()=>assert.fail()})
  await assert.rejects(doc.assets.load('later'),/Unsupported asset/)
  await assert.rejects(doc.assets.load('special'),/Unsupported asset/)
  assert.deepEqual(await encodeStudio(doc),file)
  doc.assets.dispose()
  const future = {version:13,layout:['plugin'],records:null}
  const opaque = decodeStudio(future)
  assert.equal(opaque.readOnly,true)
  const saved = await encodeStudio(opaque)
  assert.deepEqual(saved,future)
  saved.layout.pop()
  assert.deepEqual(await encodeStudio(opaque),future)
  await assert.rejects(encodeStudio({...opaque,nodes:[figure('new')]}),/read-only/)
  assert.throws(()=>decodeStudio(future,{strict:true}),UnsupportedRecordError)
  opaque.assets.dispose()
})
