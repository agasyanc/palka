import test from 'node:test'
import assert from 'node:assert/strict'
import { Assets } from 'palka/assets'
import { RenderCache } from 'palka/rendering'

function deferred() {
  let resolve,reject
  const promise = new Promise((ok,fail)=>{resolve=ok; reject=fail})
  return {promise,resolve,reject}
}
const settle = ()=>new Promise(resolve=>setImmediate(resolve))

test('image load is explicit, deduplicated and retryable; eviction retains the loader',async ()=>{
  const store = new Assets()
  const released = [], states = []
  const stop = store.watch(id=>states.push(store.get(id)?.state))
  let calls = 0
  store.lazy('image',signal=>{
    assert.equal(signal.aborted,false)
    if (++calls===1) throw Error('missing')
    return {image:calls}
  },result=>released.push(result.image))
  assert.equal(calls,0)
  assert.equal(store.get('image').state,'idle')
  const first = store.load('image')
  assert.equal(store.load('image'),first)
  assert.equal(store.get('image').state,'loading')
  await assert.rejects(first,/missing/)
  assert.equal(store.get('image').error.message,'missing')
  const [a,b] = await Promise.all([store.load('image'),store.load('image')])
  assert.equal(a,b)
  assert.equal(await store.load('image'),a)
  assert.equal(calls,2)
  assert.ok(store.unload('image'))
  assert.equal(store.unload('image'),false)
  assert.deepEqual(released,[2])
  assert.notEqual(await store.load('image'),a)
  assert.ok(store.remove('image'))
  assert.deepEqual(released,[2,3])
  assert.deepEqual(states,['idle','loading','error','loading','ready','idle','loading','ready',undefined])
  stop()
  store.register('other',42)
  assert.equal(states.length,9)
})

test('in-place pixels invalidate independent renderer caches only on touch',()=>{
  const store = new Assets()
  const pixels = new Uint8Array(4)
  store.register('canvas',pixels)
  const before = store.get('canvas')
  assert.ok(Object.isFrozen(before))
  const renderer = ()=>new RenderCache(()=>store.get('canvas').version,source=>source.slice())
  const a = renderer(), b = renderer()
  const previous = a.get(pixels)
  assert.notEqual(previous,b.get(pixels))
  pixels[0] = 123
  assert.equal(a.get(pixels),previous)
  store.touch('canvas')
  assert.equal(store.get('canvas').value,pixels)
  assert.ok(store.get('canvas').version>before.version)
  assert.equal(a.get(pixels)[0],123)
  assert.equal(b.get(pixels)[0],123)
  assert.equal(previous[0],0)
  assert.equal(store.unload('canvas'),false)
  const version = store.get('canvas').version
  store.remove('canvas')
  store.register('canvas',pixels)
  assert.ok(store.get('canvas').version>version)
})

test('a callable procedural source is data, time sampling never invalidates the resource',async ()=>{
  const store = new Assets()
  const wave = time=>Math.sin(time*2)
  store.register('wave',wave)
  const entry = store.get('wave')
  const sample = await store.load('wave')
  const frame = sample(1.5)
  assert.notEqual(frame,sample(2))
  assert.equal(frame,sample(1.5))
  assert.equal(store.get('wave'),entry)
})

test('cancel rejects immediately and frees late data without overwriting a retry',async ()=>{
  const store = new Assets(), old = deferred(), released = []
  let signal
  store.lazy('a',s=>{
    if (signal) return 'new'
    signal = s
    return old.promise
  },v=>released.push(v))
  const request = store.load('a')
  await Promise.resolve()
  assert.ok(store.cancel('a'))
  assert.equal(store.cancel('a'),false)
  assert.ok(signal.aborted)
  await assert.rejects(request,{name:'AbortError'})
  assert.equal(store.get('a').state,'idle')
  assert.equal(await store.load('a'),'new')
  old.resolve('late')
  await settle()
  assert.equal(store.get('a').value,'new')
  assert.deepEqual(released,['late'])
  store.dispose()
  assert.deepEqual(released,['late','new'])
})

test('replacement during load ignores stale errors and stale completions',async ()=>{
  for (const fail of [true,false]) {
    const store = new Assets(), job = deferred(), freed = []
    store.lazy('same',()=>job.promise,v=>freed.push(v))
    const pending = store.load('same')
    await Promise.resolve()
    store.register('same','replacement')
    await assert.rejects(pending,{name:'AbortError'})
    const ready = store.get('same')
    if (fail) job.reject(Error('old'))
    else job.resolve('old')
    await settle()
    assert.equal(store.get('same'),ready)
    assert.deepEqual(freed,fail?[]:['old'])
  }
})

test('a loading observer can share or cancel before the producer starts',async ()=>{
  const store = new Assets()
  let calls = 0, shared
  store.lazy('job',()=>++calls)
  store.watch(id=>{
    if (store.get(id)?.state==='loading') {
      shared = store.load(id)
      store.cancel(id)
    }
  })
  const pending = store.load('job')
  assert.equal(shared,pending)
  await assert.rejects(pending,{name:'AbortError'})
  assert.equal(calls,0)
})

test('clear and dispose abort requests and release owned data exactly once',async ()=>{
  const store = new Assets(), releases = []
  const release = value=>releases.push(value)
  store.register('a',1,release)
  store.register('a',1,release)
  store.register('a',2,release)
  store.lazy('b',()=>3,release)
  const pending = store.load('b')
  store.clear()
  await assert.rejects(pending,{name:'AbortError'})
  assert.equal(store.size,0)
  store.register('a',4,release)
  store.dispose()
  store.dispose()
  assert.deepEqual(releases,[1,2,4])
  assert.throws(()=>store.register('c',1),/disposed/)
  assert.throws(()=>store.watch(()=>{}),/disposed/)
  assert.equal(store.remove('a'),false)
})

test('invalid IDs, missing resources and edits before readiness fail explicitly',async ()=>{
  const store = new Assets()
  assert.throws(()=>store.register(' ',1),TypeError)
  assert.throws(()=>store.lazy('x',null),TypeError)
  assert.equal(store.get('absent'),undefined)
  await assert.rejects(store.load('absent'),/Unknown/)
  store.lazy('x',()=>1)
  assert.throws(()=>store.touch('x'),/not ready/)
})
