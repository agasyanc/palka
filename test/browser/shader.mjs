import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import axe from 'axe-core'

test('Shader gallery renders matching frames and recovers after context loss', async t => {
  const browser = await chromium.launch({ channel:'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport:{ width:1150, height:1050 }, deviceScaleFactor:2 })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://palka.test') return route.abort()
    return route.fulfill({ path:'.' + url.pathname })
  })
  await page.goto('https://palka.test/index.html#shader')
  const demo = page.locator('.shader-lab')
  const play = demo.getByRole('button')
  await play.click()
  await page.waitForFunction(()=>document.querySelector('[name=time]').valueAsNumber>0)
  await demo.locator('[name=time]').press('ArrowRight')
  assert.equal(await play.textContent(),'Play')
  await demo.locator('[name=mode]').selectOption('texture')
  await demo.locator('[name=count]').selectOption('128')
  await demo.locator('[name=detail]').selectOption('1')
  await demo.locator('[name=scale]').press('ArrowRight')
  const canvas = demo.locator('canvas')
  const size = await canvas.evaluate(el=>{
    const rect = el.getBoundingClientRect()
    return [el.width,el.height,Math.round(rect.width*2),Math.round(rect.height*2)]
  })
  assert.deepEqual(size.slice(0,2),size.slice(2))
  const tile = Math.ceil(size[0]/16)
  await demo.getByText(tile+' × '+tile).waitFor()
  const time = await demo.locator('[name=time]').inputValue()
  const stats = await page.evaluate(async ()=>{
    const {createRenderer,ribbons} = await import('/examples/shader-renderer.js')
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 128
    const gl = canvas.getContext('webgl2',{alpha:false,antialias:false})
    const {render,dispose} = createRenderer(gl)
    function pixels(p,t,mode) {
      render(p,t,mode,4,2,64)
      const bytes = new Uint8Array(256*128*4)
      gl.readPixels(0,0,256,128,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
      return bytes
    }
    const original = ribbons()
    const moved = original.with({transform:{a:0,b:1,c:-1,d:0,tx:.9,ty:.2}})
    let delta = 0
    for (const paint of [original,moved,ribbons(1)]) for (const t of [0,2.25]) {
      const a = pixels(paint,t,'direct'), b = pixels(paint,t,'texture')
      for (let i=0;i<a.length;i++) delta = Math.max(delta,Math.abs(a[i]-b[i]))
    }
    const base = pixels(original,0,'direct')
    const diff = bytes=>bytes.filter((v,i)=>Math.abs(v-base[i])>10).length
    const motion = diff(pixels(original,2,'texture'))
    const shift = diff(pixels(moved,0,'direct'))
    dispose()
    return {delta,motion,shift,error:gl.getError()}
  })
  assert.ok(stats.delta<=2,JSON.stringify(stats))
  assert.ok(stats.motion>10000 && stats.shift>10000)
  assert.equal(stats.error,0)
  await page.addScriptTag({content:axe.source})
  assert.deepEqual(await page.evaluate(async ()=>(await axe.run('.shader-lab')).violations.map(v=>v.id)),[])
  const loss = await canvas.evaluateHandle(el=>el.getContext('webgl2').getExtension('WEBGL_lose_context'))
  await loss.evaluate(ext=>ext.loseContext())
  await demo.getByText(/context lost/).waitFor()
  assert.ok(await play.isDisabled())
  await loss.evaluate(ext=>ext.restoreContext())
  await demo.getByText(tile+' × '+tile).waitFor()
  assert.equal(await demo.locator('[name=time]').inputValue(),time)
  assert.ok(await canvas.evaluate(el=>{
    const gl = el.getContext('webgl2')
    return gl.isProgram(gl.getParameter(gl.CURRENT_PROGRAM)) && gl.getError()===gl.NO_ERROR
  }))
  await page.setViewportSize({width:385,height:750})
  await page.waitForFunction(()=>{
    const el = document.querySelector('.shader-lab canvas')
    return el.width<800 && el.width===Math.round(el.getBoundingClientRect().width*2)
  })
  await play.click()
  await page.locator('a[href="#paint"]').click()
  await demo.waitFor({state:'detached'})
  assert.deepEqual(errors,[])
})

test('WebGL device ownership, targets, offscreen surfaces and restoration', async t=>{
  const browser = await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page = await browser.newPage()
  await page.route('https://palka.test/**',route=>route.fulfill({path:'.'+new URL(route.request().url()).pathname}))
  await page.goto('https://palka.test/index.html#history')
  await page.evaluate(async ()=>{
    const {WebGLDevice,WebGLRenderTarget,WebGLSurface} = await import('palka/webgl')
    const {surfaceMetrics} = await import('palka/dom')
    function check(ok,label) { if (!ok) throw Error(label) }
    function rejects(fn) {
      try { fn() } catch { return }
      throw Error('Expected failure for '+fn)
    }
    const source = {
      vertex:'#version 300 es\nvoid main(){gl_Position=vec4(0.,0.,0.,1.);}',
      fragment:'#version 300 es\nprecision highp float; out vec4 c; void main(){c=vec4(1.);}'
    }
    for (const canvas of [document.createElement('canvas'),new OffscreenCanvas(2,2)]) {
      const gl = canvas.getContext('webgl2')
      const device = new WebGLDevice(gl)
      const surface = new WebGLSurface(device)
      const size = surfaceMetrics(101,37,1.25)
      surface.resize(size)
      surface.bind()
      check(gl.getParameter(gl.VIEWPORT).join()==='0,0,126,46','fractional DPI')
      check(surface.metrics.pixelRatioX===126/101 && surface.metrics.pixelRatioY===46/37,'effective ratios')
      if (canvas.style) check(canvas.style.width==='101px','logical width')
      const texture = device.createTexture()
      gl.bindTexture(gl.TEXTURE_2D,texture)
      const buffer = device.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
      const target = device.createTarget(32,16)
      check(target instanceof WebGLRenderTarget && target.byteLength===2048,'target')
      check(gl.getParameter(gl.TEXTURE_BINDING_2D)===texture,'texture restored')
      target.bind()
      const framebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING)
      check(gl.getParameter(gl.VIEWPORT).join()==='0,0,32,16','target viewport')
      const other = device.createTarget(3,3)
      check(gl.getParameter(gl.FRAMEBUFFER_BINDING)===framebuffer,'binding preserved')
      other.dispose()
      other.dispose()
      rejects(()=>other.bind())
      surface.bind()
      check(!gl.getParameter(gl.FRAMEBUFFER_BINDING),'default framebuffer')
      const old = target.texture
      target.resize(32,16)
      rejects(()=>target.resize(0,1))
      rejects(()=>target.resize(2.5,2))
      check(target.texture===old,'unchanged and failed resize')
      target.resize(64,32)
      check(!gl.isTexture(old) && !gl.isFramebuffer(framebuffer),'release old allocation')
      const next = target.texture
      rejects(()=>device.createProgram({...source,fragment:'broken'}))
      const program = device.createProgram(source)
      check(program===device.createProgram({...source}),'program reuse')
      gl.useProgram(program)
      const external = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D,external)
      device.deleteTexture(external)
      device.dispose()
      device.dispose()
      check(!gl.isProgram(program) && !gl.isBuffer(buffer) && !gl.isTexture(texture) && !gl.isTexture(next),'cleanup')
      check(gl.isTexture(external) && !gl.isContextLost(),'host ownership')
      gl.deleteTexture(external)
      rejects(()=>device.createBuffer())
      rejects(()=>surface.bind())
      rejects(()=>target.bind())
      check(gl.getError()===gl.NO_ERROR,'clean GL state')
    }
    const gl = document.createElement('canvas').getContext('webgl2')
    const ext = gl.getExtension('WEBGL_lose_context')
    const device = new WebGLDevice(gl)
    const once = name=>new Promise(resolve=>gl.canvas.addEventListener(name,resolve,{once:true}))
    const target = device.createTarget(8,8)
    const program = device.createProgram(source)
    const lost = once('webglcontextlost')
    ext.loseContext()
    await lost
    rejects(()=>device.createTexture())
    rejects(()=>target.bind())
    const restored = once('webglcontextrestored')
    setTimeout(()=>ext.restoreContext(),50)
    await restored
    check(device.available && device.createProgram(source)!==program,'fresh program')
    rejects(()=>target.bind())
    device.createTarget(8,8).bind()
    check(gl.getError()===gl.NO_ERROR,'restored target')
    device.dispose()
  })
})
