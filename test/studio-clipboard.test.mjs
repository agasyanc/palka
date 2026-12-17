import test from 'node:test'
import assert from 'node:assert/strict'
import { Style, Appearance, Fill, Stroke } from 'palka/appearance'
import { ImagePaint, PatternPaint } from 'palka/paint'
import { RectGeometry } from 'palka/shapes'
import { Figure, Group, studioModel } from '../examples/studio/model.js'
import { StudioClipboard } from '../examples/studio/clipboard.js'
import { encodeStudio, decodeStudio } from '../examples/studio/document.js'

const box = new RectGeometry(40,20)
const source = {id:'art',kind:'external',url:'https://example.test/a.png'}
const image = new ImagePaint({asset:'art'})
const pattern = new PatternPaint({asset:'art',width:10,height:20})

async function board(t,nodes,sources=[]) {
  const doc = decodeStudio(await encodeStudio({nodes,sources}))
  const model = studioModel(doc.nodes)
  t.after(()=>{model.scene.dispose();doc.assets.dispose()})
  return {...model,doc,clipboard:new StudioClipboard(model,doc),
    save:()=>encodeStudio({...doc,nodes:model.scene.root.children})}
}

test('Studio Clipboard: selection only, nested IDs, shared graph, collisions and one undo',async t=>{
  const style = new Style(new Appearance([new Fill({id:'body',paint:image}),
    new Stroke({id:'edge',paint:pattern})]),'art')
  const outer = new Group('outer'), inner = new Group('inner')
  inner.add(new Figure(box.toPath(),style,12,10,'leaf'))
  outer.add(inner)
  outer.rotate(.42)
  const from = await board(t,[outer,new Figure(box,'#abc',0,0,'excluded'),new Figure(box,style,0,0,'last')],
    [source,{id:'secret',kind:'external',url:'private'}])
  const [a,,b] = from.doc.nodes
  from.selection.select([b,a])
  const text = from.clipboard.copy()
  assert.doesNotMatch(text,/excluded|secret|private/)
  const old = new Style(style.appearance,'art')
  const to = await board(t,[new Figure(box,old,0,0,'leaf')],[{...source,url:'./other.png'}])
  const [existing] = to.doc.nodes
  to.selection.select(existing)
  const before = await to.save()
  const original = a.children[0].children[0]
  from.recolor('#123456',true)
  assert.equal(to.clipboard.paste(text),true)
  const [group,rect] = to.selection.items
  const nested = group.children[0], leaf = nested.children[0]
  assert.equal(group.rotation,.42)
  assert.equal(group.position.x,16)
  assert.equal(leaf.position.x,12)
  const ids = [group,nested,leaf,rect].map(n=>n.id)
  assert.equal(new Set(ids).size,4)
  assert.ok(ids.every(id=>!['outer','inner','leaf','last'].includes(id)))
  assert.deepEqual(leaf.path.vertex(0),original.path.vertex(0))
  assert.notEqual(leaf.path,original.path)
  assert.equal(leaf.shape.style,rect.shape.style)
  assert.notEqual(leaf.shape.style.id,'art')
  const asset = leaf.appearance.get('body').paint.asset
  assert.notEqual(asset,'art')
  assert.equal(leaf.appearance.get('edge').paint.asset,asset)
  assert.equal(existing.appearance.get('body').paint.asset,'art')
  assert.equal(to.doc.assets.get(asset).state,'idle')
  const after = await to.save()
  assert.equal(after.assets.length,2)
  assert.equal(after.assets.find(s=>s.id===asset).url,source.url)
  assert.equal(after.assets.find(s=>s.id==='art').url,'./other.png')
  to.history.undo()
  assert.equal(to.history.canUndo,false)
  assert.deepEqual(to.selection.items,[existing])
  assert.equal(to.doc.assets.get(asset),undefined)
  assert.deepEqual(await to.save(),before)
  to.history.redo()
  assert.equal(to.selection.items[0],group)
  assert.deepEqual(await to.save(),after)
  to.clipboard.paste(text)
  assert.equal(to.doc.assets.size,2)
  assert.equal(to.selection.items[0].position.x,32)
  assert.notEqual(to.selection.items[0].id,group.id)
  to.history.undo()
  assert.deepEqual(await to.save(),after)
  const opened = decodeStudio(JSON.parse(JSON.stringify(after)))
  assert.equal(opened.nodes[1].children[0].children[0].shape.style,opened.nodes[2].shape.style)
  opened.assets.dispose()
})

test('Studio Clipboard: local links, identical assets, missing sources and invalid input',async t=>{
  const style = new Style(new Appearance([new Fill({id:'body',paint:image})]))
  const from = await board(t,[new Figure(box,style)],[source])
  from.selection.select(from.doc.nodes[0])
  const text = from.clipboard.copy()
  from.clipboard.paste(text)
  assert.equal(from.selection.items[0].shape.style,from.doc.nodes[0].shape.style)
  const to = await board(t,[],[{...source,id:'other'}])
  assert.equal(to.clipboard.paste('unrelated'),false)
  assert.throws(()=>to.clipboard.paste(text.slice(0,-2)))
  assert.equal(to.history.canUndo,false)
  to.clipboard.paste(text)
  assert.equal(to.selection.items[0].appearance.get('body').paint.asset,'other')
  assert.equal(to.doc.assets.size,1)
  const missing = await board(t,[new Figure(box,pattern)])
  missing.selection.select(missing.doc.nodes[0])
  to.clipboard.paste(missing.clipboard.copy())
  const id = to.selection.items[0].appearance.get('body').paint.asset
  assert.equal(to.doc.sources.find(s=>s.id===id).kind,'missing')
  to.history.undo()
  assert.equal(to.doc.assets.size,1)
})
