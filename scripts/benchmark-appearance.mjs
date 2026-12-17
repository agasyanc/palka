// Run after npm run build. This measures editing and history, excluding draw and notifications.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { Appearance, Fill, Stroke } from 'palka/appearance'
import { History, Transaction } from 'palka/history'

const count = 10_000
const steps = 10
const median = values => values.sort((a,b) => a-b)[Math.floor(values.length/2)].toFixed(3)
const initial = () => new Appearance([
  new Stroke({id:'border', paint:'#111', width:8}),
  new Fill({id:'body', paint:'#f70'}),
  new Stroke({id:'edge', paint:'#fff', width:1}),
  new Fill({id:'highlight', paint:'#fff', opacity:.2})
])

// Paint and dash are immutable in all three cases.
const clone = items => items.map(item => ({...item}))
class Mutable {
  items = clone(initial().items)
  get width() { return this.items[2].width }
  set width(value) { this.items[2].width = value }
  captureSnapshot() { return clone(this.items) }
  applySnapshot(items) { this.items = clone(items) }
}
class Field extends Mutable {
  captureSnapshot() { return this.width }
  applySnapshot(value) { this.width = value }
}
class Owner {
  constructor(appearance = initial()) { this.appearance = appearance }
  get width() { return this.appearance.items[2].width }
  set width(value) { this.appearance = this.appearance.update('edge',{width:value}) }
  captureSnapshot() { return this.appearance }
  applySnapshot(value) { this.appearance = value }
}

function measure(label, targets, update) {
  const history = new History(), tx = new Transaction()
  history.limit = 1
  const samples = { beginCommit:[], preview:[], undo:[] }
  const repeats = targets.length === 1 ? 500 : 1
  for (let round=0; round<18; round++) {
    let capture = 0, preview = 0, undo = 0
    for (let repeat=0; repeat<repeats; repeat++) {
      const t0 = performance.now()
      tx.begin(targets)
      const t1 = performance.now()
      for (let i=0; i<steps; i++) update(i+2)
      const t2 = performance.now()
      tx.commit(history)
      const t3 = performance.now()
      history.undo()
      const t4 = performance.now()
      capture += t1-t0+t3-t2
      preview += t2-t1
      undo += t4-t3
      assert.equal(targets[0].width,1)
      assert.ok(history.redo())
      assert.equal(targets.at(-1).width,steps+1)
      history.undo()
    }
    if (round < 3) continue
    samples.beginCommit.push(capture/repeats)
    samples.preview.push(preview/repeats/steps)
    samples.undo.push(undo/repeats)
  }
  console.log(label, Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,median(v)])))
}

console.log(process.version,process.platform,process.arch,count,'objects, median of 15 gestures (ms)')
for (const Model of [Mutable,Field,Owner]) {
  const objects = Array.from({length:count},()=>new Model())
  measure(Model.name,objects,width=>{ for (const object of objects) object.width = width })
}
// A uniform absolute edit can reuse one result across independent owners.
const shared = initial()
const objects = Array.from({length:count},()=>new Owner(shared))
measure('One result, many owners',objects,width=>{
  const next = shared.update('edge',{width})
  for (const object of objects) object.appearance = next
})
// All consumers of a linked style would observe this single editable owner.
const style = new Owner(shared)
measure('One linked owner',[style],width=>{ style.width = width })
