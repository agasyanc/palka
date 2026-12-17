import test from 'node:test'
import assert from 'node:assert/strict'
import { Codec, Serializer } from 'palka/serialization'
import { openBoard } from '../examples/board.js'

class Label {
  constructor(text) { this.text = text }
}

class LabelCodec extends Codec {
  type = 'demo.label'
  version = 3
  encode(label) { return {text:label.text} }
  decode(data) {
    if (typeof data?.text !== 'string') throw new TypeError('Invalid label')
    return new Label(data.text)
  }
}

class Panel {
  constructor(label) { this.label = label }
}

const row = {type:'demo.label',version:3,data:{text:'A'}}

test('explicit nested records round-trip without exposing runtime state',()=>{
  const io = new Serializer()
  io.register(Label,new LabelCodec())
  io.register(Panel,{
    type:'panel', version:1,
    encode:(panel,s)=>s.encode(panel.label),
    decode:(data,s)=>new Panel(s.decode(data,Label))
  })
  const panel = new Panel(new Label('A'))
  panel.label.cache = panel
  const json = JSON.stringify(io.encode(panel))
  assert.deepEqual(JSON.parse(json),{type:'panel',version:1,data:row})
  assert.deepEqual(io.decode(JSON.parse(json),Panel),new Panel(new Label('A')))
  assert.throws(()=>io.decode(row,Panel),/Unexpected type/)
  assert.throws(()=>io.decode({...row,data:42}),/Invalid label/)
})

test('migrations run in ascending order on payloads, current writes skip all steps',()=>{
  const io = new Serializer()
  io.register(Label,new LabelCodec())
  const calls = []
  io.migrate(row.type,2,data=>{calls.push(2); return {text:data.name}})
  io.migrate(row.type,1,data=>{calls.push(1); return {name:data}})
  const old = Object.freeze({type:row.type,version:1,data:'A'})
  assert.deepEqual(io.encode(io.decode(old)),row)
  assert.deepEqual(io.decode(row),new Label('A'))
  assert.deepEqual(calls,[1,2])
  assert.deepEqual(io.decode({...old,version:2,data:{name:'B'}}),new Label('B'))
  assert.deepEqual(calls,[1,2,2])
})

test('missing, future and failed steps never reach the model constructor',()=>{
  const io = new Serializer()
  let calls = 0
  const codec = new LabelCodec()
  codec.decode = ()=>{calls++; return new Label('')}
  io.register(Label,codec)
  assert.throws(()=>io.decode({...row,version:4}),/Unknown demo.label version/)
  assert.throws(()=>io.decode({...row,version:1}),/Missing migration/)
  io.migrate(row.type,1,()=>{throw Error('Upgrade failed')})
  io.migrate(row.type,2,()=>undefined)
  assert.throws(()=>io.decode({...row,version:1}),/Upgrade failed/)
  assert.throws(()=>io.decode({...row,version:2}),/Missing migration result/)
  assert.equal(calls,0)
})

test('registrations are isolated, exact and safely disposable including their steps',()=>{
  const io = new Serializer()
  class RichLabel extends Label {}
  const release = io.register(Label,new LabelCodec())
  io.migrate(row.type,2,()=>row.data)
  assert.throws(()=>io.register(Panel,new LabelCodec()),/Duplicate/)
  assert.throws(()=>io.register(Label,{...new LabelCodec(),type:'other',encode(){},decode(){}}),/Duplicate/)
  assert.throws(()=>io.encode(new RichLabel('B')),/Unregistered/)
  assert.throws(()=>new Serializer().decode(row),/Unknown type/)
  release()
  assert.throws(()=>io.decode(row),/Unknown type/)
  assert.throws(()=>io.encode(new Label('A')),/Unregistered/)
  io.register(Label,new LabelCodec())
  release()
  assert.deepEqual(io.decode(row),new Label('A'))
  assert.throws(()=>io.decode({...row,version:2}),/Missing migration/)
})

test('invalid headers, registrations, steps and decoder output fail explicitly',()=>{
  const io = new Serializer()
  for (const version of [0,-1,1.1,'1',NaN,Number.MAX_SAFE_INTEGER+1]) {
    assert.throws(()=>io.register(Label,Object.assign(new LabelCodec(),{version})),TypeError)
    assert.throws(()=>io.decode({...row,version}),TypeError)
  }
  for (const record of [null,[],{},'{}',{type:'demo.label',version:3},{...row,type:' '}])
    assert.throws(()=>io.decode(record),TypeError)
  assert.throws(()=>io.migrate(row.type,1,x=>x),/Unknown type/)
  assert.throws(()=>io.register(Label,{type:'',version:1}),TypeError)
  io.register(Label,{...new LabelCodec(),encode(){},decode:()=>new Panel()})
  for (const from of [0,1.5,3,4]) assert.throws(()=>io.migrate(row.type,from,x=>x),TypeError)
  io.migrate(row.type,1,x=>x)
  assert.throws(()=>io.migrate(row.type,1,x=>x),/Duplicate migration/)
  assert.throws(()=>io.decode(row),/Incorrect decoded class/)
  assert.throws(()=>io.encode(new Label('A')),/Missing data/)
})

test('Board v1 preserves exact wire layout, order, stable IDs and operation deduplication',()=>{
  const json = '{"version":1,"strokes":[{"id":"b","origin":[3,-2],"points":[[2,1],[9,0]]},{"id":"a","origin":[1,1],"points":[[0,0],[1,1]]}],"applied":["a","z"]}'
  const board = openBoard(json)
  assert.equal(board.save(),json)
  board.receive('{"id":"z","target":"b","delta":[1,0]}')
  assert.equal(board.save(),json)
  board.move('a',2,3)
  const reopened = openBoard(board.save())
  reopened.receive(board.outbox[0])
  assert.equal(reopened.save(),board.save())
  assert.equal(reopened.history.canUndo,false)
  assert.deepEqual(reopened.outbox,[])
  board.scene.dispose()
  reopened.scene.dispose()
})

test('Board rejects invalid coordinates, IDs, incomplete strokes and future versions',()=>{
  const row = {id:'x',origin:[1,2],points:[[0,0],[1,1]]}
  const open = (strokes,version=1)=>openBoard(JSON.stringify({version,strokes,applied:[]}))
  assert.throws(()=>open([row],2),/Unknown board/)
  assert.throws(()=>open([row,row]),/Invalid ID/)
  assert.throws(()=>open([{...row,id:'root'}]),/Invalid ID/)
  assert.throws(()=>open([{...row,origin:[.5,0]}]),/integer coordinates/)
  assert.throws(()=>open([{...row,points:[[0,0]]}]),/Invalid stroke/)
})
