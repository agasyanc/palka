import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Camera, CameraControls, HandTool } from 'palka/camera'
import { Point } from 'palka/geometry'
import { Tools } from 'palka/tools'

const at = (screenX,screenY) => ({screenX,screenY})
function setup(zoomFactor) {
  const camera = new Camera({zoom:2})
  const controls = new CameraControls(camera)
  const boxes = [], updates = []
  const hand = new HandTool(controls, {
    zoomFactor, fit: bounds => boxes.push(bounds.to_xywh),
    update: tool => updates.push(tool.cursor)
  })
  return {camera,controls,hand,boxes,updates}
}

test('pan locks on press, uses logical pixels and applies the release delta',()=>{
  const {hand,camera,updates} = setup()
  hand.pointerdown(at(5,8))
  hand.setZoom(true)
  hand.pointerdrag(at(12,10))
  assert.equal(hand.cursor,'grabbing')
  hand.pointerup(at(15,18))
  assert.deepEqual(camera.pan,new Point(10,10))
  assert.deepEqual(updates,['grabbing','zoom-in'])
  hand.setZoom(false)
  hand.pointerdown(at(20,20))
  hand.pointerdrag(at(30,40))
  assert.equal(hand.cancel(),true)
  hand.pointerup(at(60,70))
  assert.deepEqual(camera.pan,new Point(20,30))
  assert.equal(hand.cursor,'grab')
})

test('click zoom is anchored and reversible, a reverse drag fits a world box exactly once',()=>{
  const {hand,camera,boxes} = setup(2)
  hand.setZoom(true)
  hand.pointerdown(at(80,40))
  hand.pointerup(at(80,40))
  assert.equal(camera.zoom,4)
  assert.deepEqual(camera.toWorld(80,40),new Point(40,20))
  hand.setZoom(true,true)
  assert.equal(hand.cursor,'zoom-out')
  hand.pointerdown(at(80,40))
  hand.pointerup(at(80,40))
  assert.equal(camera.zoom,2)
  hand.pointerdown(at(80,70))
  hand.setZoom(false)
  hand.pointerdrag(at(20,10))
  assert.deepEqual(hand.zoomBox.to_xywh,[10,5,30,30])
  assert.equal(hand.cursor,'zoom-in')
  hand.pointerup(at(10,10))
  hand.pointerup(at(10,10))
  assert.deepEqual(boxes,[[5,5,35,30]])
  assert.equal(hand.zoomBox,null)
  assert.equal(hand.cursor,'grab')
  for (const invalid of [0,1,NaN,Infinity]) assert.throws(()=>setup(invalid),RangeError)
})

test('temporary hand cancels the box on Escape and release, and forgets modifiers',()=>{
  const {hand,camera,boxes} = setup()
  const tools = new Tools({},[{name:'draw'},hand])
  const release = tools.temporary('hand')
  hand.setZoom(true,true)
  hand.pointerdown(at(0,0))
  hand.pointerdrag(at(30,50))
  assert.equal(tools.cancel(),true)
  assert.equal(tools.cancel(),false)
  assert.equal(hand.zoomBox,null)
  assert.equal(hand.cursor,'zoom-out')
  hand.pointerdown(at(5,10))
  hand.pointerdrag(at(30,60))
  release()
  hand.pointerup(at(40,60))
  assert.equal(tools.active.name,'draw')
  assert.equal(hand.cursor,'grab')
  assert.equal(hand.zoomBox,null)
  assert.equal(camera.zoom,2)
  assert.deepEqual(boxes,[])
})
