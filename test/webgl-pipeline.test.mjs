import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix } from 'palka/geometry'
import { WebGLPipeline, WebGLRenderContext } from 'palka/webgl-pipeline'

class Branch {
  constructor(name, localMatrix = new Matrix(), children = []) {
    Object.assign(this,{name,localMatrix,children})
  }
}

test('camera, nested rotations, reflection and inherited opacity stop at sibling boundaries',()=>{
  const view = {matrix:Matrix.translation(5,8).scale(2,2)}
  const ctx = new WebGLRenderContext({},view,{})
  const a = new Branch('a',Matrix.rotation(Math.PI/2),[new Branch('leaf',Matrix.translation(2,4).toJSON())])
  const b = new Branch('b',Matrix.scale(-1,2))
  const root = new Branch('root',Matrix.translation(10,8),[a,b])
  const pipeline = new WebGLPipeline({opacity:(_,n)=>n===a ? .2 : .5})
  const log = []
  pipeline.register(Branch,{render:({matrix,opacity},node)=>log.push([node.name,matrix,opacity])})
  pipeline.render(ctx,root)
  const base = view.matrix.multiply(root.localMatrix)
  const rotated = base.multiply(a.localMatrix)
  assert.deepEqual(log,[
    ['root',base,.5],['a',rotated,.1],['leaf',rotated.multiply(a.children[0].localMatrix),.05],
    ['b',base.multiply(b.localMatrix),.25]
  ])
  assert.equal(ctx.matrix,view.matrix)
  assert.equal(ctx.opacity,1)
})

test('invisible and rejected groups skip entire branches before opacity or transform',()=>{
  const skipped = new Branch('culled',null,[new Branch('invalid')])
  const hidden = new Branch('hidden',null,[new Branch('invalid')])
  hidden.visible = false
  const drawn = []
  const pipeline = new WebGLPipeline({
    visible:(_,node)=>node!==skipped,
    opacity:(_,node)=>{drawn.push(node.name); return 1}
  })
  pipeline.renderSiblings({matrix:new Matrix(),opacity:1},[skipped,new Branch('a'),hidden,new Branch('b')])
  assert.deepEqual(drawn,['a','b'])
})

test('exception unwinds custom traversal and draw remains a direct dispatch',()=>{
  const matrix = new Matrix()
  const ctx = {matrix,opacity:.8}
  const pipeline = new WebGLPipeline({
    opacity:()=>.5,
    renderNode(c,n){ pipeline.renderChildren(c,n); pipeline.draw(c,n) }
  })
  const log = []
  pipeline.register(Branch,{render(c,n){
    log.push([n.name,c.opacity])
    if (n.name==='fail') throw Error('failed draw')
  }})
  const node = new Branch('root',Matrix.translation(3,5),[new Branch('child'),new Branch('fail')])
  assert.throws(()=>pipeline.render(ctx,node),/failed draw/)
  assert.equal(ctx.matrix,matrix)
  pipeline.draw(ctx,node)
  assert.deepEqual(log,[['child',.2],['fail',.2],['root',.8]])
})

test('only compatible runs batch and inherited opacity is never bypassed',()=>{
  const ctx = {matrix:new Matrix(),opacity:1}
  const nodes = [new Branch('a'),new Branch('b'),new Branch('c',Matrix.translation(2,1)),new Branch('d')]
  const log = []
  const handler = {
    canBatch:()=>true,
    render(c,n){ log.push([n.name,c.matrix.tx,c.opacity]) },
    renderBatch(_,items){ log.push(items.map(n=>n.name).join('')) }
  }
  const pipeline = new WebGLPipeline()
  pipeline.register(Branch,handler)
  pipeline.renderSiblings(ctx,nodes)
  assert.deepEqual(log,['ab',['c',2,1],['d',0,1]])
  handler.batchTransforms = 'local'
  log.length = 0
  pipeline.renderSiblings(ctx,nodes)
  assert.deepEqual(log,['abcd'])
  const faded = new WebGLPipeline({opacity:()=>.4})
  faded.register(Branch,handler)
  log.length = 0
  faded.renderSiblings(ctx,nodes)
  assert.deepEqual(log,[['a',0,.4],['b',0,.4],['c',2,.4],['d',0,.4]])
})
