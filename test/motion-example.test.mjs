import { test } from 'node:test'
import assert from 'node:assert/strict'
import { duration, flight } from '../examples/motion.js'

function near(actual, expected) {
  assert.ok(Math.abs(actual-expected)<1e-8, actual+' vs '+expected)
}

test('flight graph and plane share the same velocity at every marker',()=>{
  for (const profile of ['Ease','Stop','Reverse','Overshoot']) {
    const {graph,at} = flight(profile)
    assert.equal(graph.length,401)
    for (const [i,{time,speed}] of graph.entries()) {
      assert.equal(time,i/100)
      assert.ok(Number.isFinite(speed) && speed>=0)
      assert.equal(at(time).speed,speed)
      assert.ok(Number.isFinite(at(time).angle))
    }
    assert.equal(graph.at(-1).time,duration)
    assert.equal(graph.at(-1).speed,0)
    assert.equal(at(2,'Fixed').angle,0)
    if (profile==='Ease') {
      assert.equal(at(0).speed,0)
      near(at(2).speed,Math.max(...graph.map(p=>p.speed)))
    }
  }
})

test('paused frames are independent of seek order and keep the path tangent',()=>{
  const {at} = flight('Stop')
  const saved = at(2)
  for (const t of [4,2.5,0,1.5,2.1]) {
    const frame = at(t)
    if (t>=1.5 && t<=2.5) {
      assert.deepEqual(frame.position,saved.position)
      assert.equal(frame.state,'Stopped')
      assert.equal(frame.speed,0)
      near(frame.angle,at(t,'Path').angle)
    }
    assert.deepEqual(at(2),saved)
  }
  assert.ok(at(1.49).speed>0 && at(2.51).speed>0)
})

test('reverse flips travel heading only between the two stationary joins',()=>{
  const {at} = flight('Reverse')
  for (const time of [1,1.5,1.51,2,2.49,2.5,3]) {
    const travel = at(time), path = at(time,'Path')
    const returning = time>1.5 && time<2.5
    near(Math.cos(travel.angle-path.angle),returning ? -1 : 1)
    assert.equal(travel.state==='Returning',returning)
    assert.equal(travel.speed===0,time===1.5 || time===2.5)
    assert.deepEqual(travel.position,path.position)
    assert.equal(travel.speed,path.speed)
  }
})

test('overshoot follows the endpoint tangent and returns to the exact destination',()=>{
  const {at} = flight('Overshoot')
  const peak = at(2.4), finish = at(4)
  near(peak.progress,1.08)
  assert.equal(peak.speed,0)
  assert.equal(at(2.39).state,'Forward')
  assert.equal(at(2.41).state,'Returning')
  near(peak.position.subtract(finish.position).angle(),finish.angle)
  near(Math.cos(at(3).angle-finish.angle),-1)
  assert.deepEqual(finish.position,flight('Ease').at(4).position)
})
