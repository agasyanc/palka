import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import axe from 'axe-core'

test('one scene matches in Canvas and WebGL across alpha, order, rotation and culling',async t=>{
  const browser = await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page = await browser.newPage({viewport:{width:950,height:900},deviceScaleFactor:1.25})
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('https://palka.test/**',route=>route.fulfill({path:'.'+new URL(route.request().url()).pathname}))
  await page.goto('https://palka.test/index.html#pipelines')
  const panel = page.locator('.pipelines')
  await panel.getByText('Canvas 12 · WebGL 12').waitFor()
  await panel.locator('[name=angle]').press('ArrowRight')
  await panel.locator('[name=zoom]').press('Home')
  await panel.getByText('Canvas 36 · WebGL 36').waitFor()
  await panel.locator('[name=pan]').press('End')
  await panel.locator('[name=zoom]').press('End')
  await panel.getByRole('checkbox').uncheck()
  await panel.getByText('Canvas 36 · WebGL 36').waitFor()
  await panel.getByRole('button').click()
  await page.addScriptTag({content:axe.source})
  assert.deepEqual(await page.evaluate(async ()=>(await axe.run('.pipelines')).violations.map(v=>v.id)),[])
  await page.evaluate(async ()=>{
    const {makeScene,frame,canvasPass,webglPass} = await import('/examples/pipelines.js')
    const scene = makeScene()
    const size = 320
    function context(kind) {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      return canvas.getContext(kind,{alpha:false,antialias:true})
    }
    const ctx = context('2d'), gl = context('webgl2')
    const canvas = canvasPass(ctx), gpu = webglPass(gl)
    function check(ok,label){ if (!ok) throw Error(label) }
    function compare(cull=true,pan=0) {
      const view = frame(size,size,1,pan,cull)
      const n = canvas.draw(scene,view)
      check(n===gpu.draw(scene,view),'draw order count')
      const a = ctx.getImageData(0,0,size,size).data
      const b = new Uint8Array(a.length)
      gl.readPixels(0,0,size,size,gl.RGBA,gl.UNSIGNED_BYTE,b)
      // Edge coverage differs between Canvas AA and MSAA. Compare flat interiors.
      let checked = 0
      for (let y=1;y<size-1;y++) for (let x=1;x<size-1;x++) {
        const i = (y*size+x)*4, j = ((size-1-y)*size+x)*4
        if ([4,-4,size*4,-size*4].some(d=>a[i]!==a[i+d] || a[i+1]!==a[i+d+1] || a[i+2]!==a[i+d+2])) continue
        for (let k=0;k<4;k++) check(Math.abs(a[i+k]-b[j+k])<=4,'pixel mismatch at '+x+','+y)
        checked++
      }
      check(checked>size*size*.8,'insufficient coverage')
      return b
    }
    const first = compare()
    check(first.some((v,i)=>i%4===0 && v>100),'empty pass')
    check(compare(false).every((v,i)=>first[i]===v),'culling changed pixels')
    const group = scene.root.children[1]
    for (const child of [...group.children]) group.insertAt(0,child)
    check(compare().filter((v,i)=>Math.abs(v-first[i])>8).length>1000,'order has no effect')
    group.rotate(.4)
    group.opacity = .35
    scene.root.updateWorldMatrix()
    compare(true,106)
    group.opacity = 0
    check(compare().every((v,i)=>v===[17,21,42,255][i%4]),'inherited zero alpha')
    gpu.dispose()
    scene.dispose()
  })
  const loss = await panel.locator('canvas').last().evaluateHandle(el=>el.getContext('webgl2').getExtension('WEBGL_lose_context'))
  await loss.evaluate(ext=>ext.loseContext())
  await panel.getByText(/WebGL unavailable/).waitFor()
  await loss.evaluate(ext=>ext.restoreContext())
  await panel.getByText('Canvas 36 · WebGL 36').waitFor()
  await page.locator('a[href="#history"]').click()
  await panel.waitFor({state:'detached'})
  assert.deepEqual(errors,[])
})
