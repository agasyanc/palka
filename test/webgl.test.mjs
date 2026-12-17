import test from 'node:test'
import assert from 'node:assert/strict'
import { WebGLDevice, WebGLSurface } from 'palka/webgl'

// Inject failures that are difficult to produce reliably on a physical GPU.
function context() {
  const handles = new Set()
  const create = ()=>{ const handle = {}; handles.add(handle); return handle }
  const remove = handle=>{ if (handle) assert.ok(handles.delete(handle),'duplicate delete') }
  return {
    handles, canvas:new EventTarget(), isContextLost:()=>false,
    createFramebuffer:create, deleteFramebuffer:remove, createTexture:create, deleteTexture:remove,
    createProgram:create, deleteProgram:remove, createShader:create, deleteShader:remove,
    createBuffer:create, deleteBuffer:remove,
    MAX_TEXTURE_SIZE:1, FRAMEBUFFER_COMPLETE:2,
    getParameter:key=>key===1 ? 2048 : null,
    checkFramebufferStatus:()=>2,
    bindTexture(){}, bindFramebuffer(){}, texStorage2D(){}, texParameteri(){}, framebufferTexture2D(){},
    shaderSource(){}, compileShader(){}, getShaderParameter:()=>true, attachShader(){},
    linkProgram(){}, getProgramParameter:()=>false, getProgramInfoLog:()=>'link failure'
  }
}

test('failed compilation, link and allocation leave no partial resources in the device',()=>{
  const gl = context(), device = new WebGLDevice(gl)
  const sources = {vertex:'v',fragment:'f'}
  assert.throws(()=>device.createProgram(sources),/link failure/)
  assert.equal(gl.handles.size,0)
  gl.createShader = ()=>null
  assert.throws(()=>device.createProgram(sources),/allocation/)
  assert.equal(gl.handles.size,0)
  gl.createFramebuffer = ()=>null
  assert.throws(()=>device.createTarget(8,8),/allocation/)
  assert.equal(gl.handles.size,0)
  device.dispose()
})

test('incomplete resize retains the original attachment and permits retry',()=>{
  const gl = context(), device = new WebGLDevice(gl)
  const target = device.createTarget(8,8)
  const old = target.texture
  gl.checkFramebufferStatus = ()=>0
  assert.throws(()=>target.resize(16,16),/Incomplete/)
  assert.equal(target.texture,old)
  assert.equal(target.byteLength,256)
  assert.equal(gl.handles.size,2)
  gl.checkFramebufferStatus = ()=>2
  target.resize(16,16)
  assert.equal(gl.handles.size,2)
  assert.ok(!gl.handles.has(old))
  device.dispose()
  assert.equal(gl.handles.size,0)
})

test('disposing during loss detaches callbacks and invalidates borrowed resources',()=>{
  const gl = context(), events = []
  const device = new WebGLDevice(gl,{onLost:()=>events.push('lost'),onRestored:()=>events.push('restored')})
  const target = device.createTarget(16,8)
  const surface = new WebGLSurface(device)
  const event = new Event('webglcontextlost',{cancelable:true})
  gl.isContextLost = ()=>true
  gl.canvas.dispatchEvent(event)
  assert.ok(event.defaultPrevented)
  assert.throws(()=>target.bind())
  assert.throws(()=>surface.bind())
  device.dispose()
  gl.isContextLost = ()=>false
  gl.canvas.dispatchEvent(new Event('webglcontextrestored'))
  assert.deepEqual(events,['lost'])
  assert.equal(device.available,false)
})

test('early release is idempotent and device cleanup skips unrelated handles',()=>{
  const gl = context(), device = new WebGLDevice(gl)
  const outside = gl.createTexture()
  const buffer = device.createBuffer(), texture = device.createTexture()
  device.deleteBuffer(buffer)
  device.deleteTexture(texture)
  device.deleteTexture(texture)
  device.deleteTexture(outside)
  device.dispose()
  assert.deepEqual([...gl.handles],[outside])
})
