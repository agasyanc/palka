import test from 'node:test'
import assert from 'node:assert/strict'
import { Serializer, EncodeContext, DecodeContext } from 'palka/serialization'
import { cameraArtwork, studioModel } from '../examples/studio/model.js'
import { encodeFigures, decodeFigures } from '../examples/studio/serialization.js'

class Node {
  constructor(id,children=[]) { this.id = id; this.children = children }
}
class Note {}
function setup() {
  const io = new Serializer()
  io.register(Note,{
    type:'note',version:1,
    encode:()=>null,
    decode(_,context) {
      assert.equal(context.reference,undefined)
      return new Note()
    }
  })
  io.register(Node,{
    type:'group',version:2,space:'node',id:n=>n.id,
    encode(n,c) { return {children:n.children.map(child=>c.ref(child)),note:c.encode(new Note())} },
    decode(data,c) {
      const current = c.reference
      const children = data.children.map(key=>c.resolve(key,Node))
      if (data.note) c.decode(data.note,Note)
      assert.equal(c.reference,current)
      return new Node(current.id,children)
    }
  })
  return io
}
const key = id=>({space:'node',id})
const row = (id,...ids)=>({...key(id),type:'group',version:2,data:{children:ids.map(key)}})

test('diamond, forward references, nested inline scope and one migration per identity',()=>{
  const io = setup()
  let calls = 0
  io.migrate('group',1,children=>{ calls++; return {children} })
  const leaf = new Node('leaf')
  const root = new Node('root',[new Node('a',[leaf]),new Node('b',[leaf])])
  const write = new EncodeContext(io)
  const ref = write.ref(root)
  assert.deepEqual(ref,key('root'))
  assert.equal(write.ref(root),ref)
  assert.equal(write.records.length,4)
  const rows = write.records.map(r=>r.id==='leaf' ? {...r,version:1,data:[]} : r).reverse()
  const read = new DecodeContext(io,rows)
  assert.equal(calls,0)
  const [a,b] = read.resolve(ref,Node).children
  assert.equal(a.children[0],b.children[0])
  assert.equal(read.resolve(key('leaf')),a.children[0])
  assert.equal(calls,1)
  assert.equal(read.reference,undefined)
  assert.throws(()=>read.resolve(ref,Note),/Unexpected type/)
  assert.notEqual(new DecodeContext(io,rows).resolve(ref),read.resolve(ref))
  assert.throws(()=>io.encode(root),/EncodeContext/)
})

test('space scopes identity independently of type, including same IDs and separators',()=>{
  const io = setup()
  class Asset extends Node {}
  io.register(Asset,{type:'image',space:'node/a',version:1,id:a=>a.id,
    encode:()=>null,decode:(_,c)=>new Asset(c.reference.id)})
  const write = new EncodeContext(io)
  const refs = [new Node('a/b'),new Asset('b'),new Node('b')].map(v=>write.ref(v))
  const read = new DecodeContext(io,write.records)
  assert.deepEqual(refs.map(ref=>read.resolve(ref).id),['a/b','b','b'])
  assert.throws(()=>write.ref(new Node('b')),/Duplicate reference/)
  assert.throws(()=>new DecodeContext(io,[row('b'),row('b')]),/Duplicate reference/)
  assert.throws(()=>write.ref(new Note()),/no reference identity/)
  for (const id of ['',null,' ',3,' edge']) {
    assert.throws(()=>write.ref(new Node(id)),/Invalid reference/)
    assert.throws(()=>read.resolve(key(id)),/Invalid reference/)
    assert.throws(()=>new DecodeContext(io,[row(id)]),/Invalid reference/)
  }
})

test('wrong space, class, ID, missing links and cycles fail without poisoning later reads',()=>{
  const io = setup()
  const bad = {...row('x'),space:'asset'}
  const read = new DecodeContext(io,[bad,row('a','b'),row('b','a'),row('c'),row('d','missing')])
  assert.throws(()=>read.resolve(bad),/reference space/)
  assert.throws(()=>read.resolve(key('c'),Note),/Unexpected type/)
  assert.throws(()=>read.resolve(key('a')),/Cyclic reference/)
  assert.throws(()=>read.resolve(key('d')),/Missing reference/)
  assert.throws(()=>read.resolve(key('d')),/Missing reference/)
  assert.equal(read.reference,undefined)
  assert.equal(read.resolve(key('c')).id,'c')
  const n = new Node('loop')
  n.children.push(n)
  const write = new EncodeContext(io)
  assert.throws(()=>write.ref(n),/Cyclic reference/)
  class Broken {}
  const codec = {type:'bad',version:1,space:'asset',encode:()=>null,decode:()=>new Broken()}
  assert.throws(()=>io.register(Broken,codec),/Invalid codec/)
  io.register(Broken,{...codec,id:()=>'other'})
  assert.throws(()=>new DecodeContext(io,[{...bad,type:'bad',version:1}]).resolve(bad),/Incorrect decoded ID/)
})

test('Studio camera round-trips with stable node IDs, local fills and one linked style in any order',()=>{
  const originals = cameraArtwork()
  originals[0].rotation = .45
  originals[0].shear = -.25
  originals[0].scale.x = 2
  const graph = encodeFigures(originals)
  assert.equal(graph.records.length,24)
  assert.deepEqual(graph.records.filter(r=>r.space==='style').map(r=>r.id),['reflection'])
  const file = JSON.parse(JSON.stringify(graph))
  file.records.reverse()
  const nodes = decodeFigures(file)
  assert.deepEqual(encodeFigures(nodes),graph)
  const [a,b] = nodes.filter(n=>n.shape.style)
  const style = a.shape.style
  assert.equal(style,b.shape.style)
  assert.notEqual(style,originals.find(n=>n.shape.style).shape.style)
  const m = studioModel(nodes)
  m.selection.select([a])
  const initial = a.color
  m.recolor('#123456',true)
  assert.equal(a.color,'#123456')
  assert.equal(b.color,a.color)
  m.history.undo()
  assert.equal(m.history.canUndo,false)
  assert.deepEqual([a.color,b.color],[initial,initial])
  m.history.redo()
  assert.deepEqual([a.color,b.color],['#123456','#123456'])
  m.recolor('#abcdef')
  assert.equal(a.shape.style,null)
  assert.equal(b.color,'#123456')
  m.history.undo()
  assert.equal(a.shape.style,style)
  m.history.redo()
  assert.equal(a.shape.style,null)
  const reopened = decodeFigures(JSON.parse(JSON.stringify(encodeFigures(nodes))))
  assert.equal(reopened.find(n=>n.id===a.id).shape.style,null)
  assert.equal(reopened.find(n=>n.id===b.id).shape.style.id,'reflection')
  m.scene.dispose()
})
