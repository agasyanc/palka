import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import axe from 'axe-core'

test('Assets gallery: decode, unload, draw, replay arbitrary frames and tear down', async t=>{
  const browser = await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page = await browser.newPage({viewport:{width:1150,height:960},deviceScaleFactor:2})
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror',error=>errors.push(error.message))
  let loads = 0
  await page.route('**/*',route=>{
    const url = new URL(route.request().url())
    if (url.origin!=='https://palka.test') return route.abort()
    if (url.pathname.endsWith('.png') && route.request().resourceType()==='fetch') {
      loads++
      if (loads===1) return route.fulfill({status:404,body:''})
    }
    return route.fulfill({path:'.'+url.pathname})
  })
  await page.goto('https://palka.test/index.html#assets')
  const panel = page.locator('.asset-lab')
  const click = name=>panel.getByRole('button',{name,exact:true}).click()
  const pixels = i=>panel.locator('canvas').nth(i).evaluate(el=>el.toDataURL())
  const idle = await pixels(0)
  const image = await panel.locator('canvas').first()
  assert.equal(loads,0)
  await click('Load PNG')
  await click('Retry')
  await panel.getByText('ready',{exact:true}).waitFor()
  const loaded = await pixels(0)
  assert.ok(loaded!==idle)
  assert.ok(await image.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3 && v>0)))
  await click('Unload')
  assert.ok(await pixels(0)===idle)
  await click('Load PNG')
  await panel.getByText('ready',{exact:true}).waitFor()
  assert.ok(await pixels(0)===loaded)
  assert.equal(loads,3)
  await click('Clear')
  const empty = await pixels(1)
  const version = ()=>panel.locator('output').last().textContent()
  const v = await version()
  const bitmap = panel.locator('canvas').nth(1)
  const box = await bitmap.boundingBox()
  await page.mouse.move(box.x+20,box.y+30)
  await page.mouse.down()
  await page.mouse.move(box.x+135,box.y+85,{steps:4})
  await page.mouse.up()
  assert.notEqual(await version(),v)
  assert.ok(await pixels(1)!==empty)
  await click('Clear')
  assert.ok(await pixels(1)===empty)
  await bitmap.press('Enter')
  assert.ok(await pixels(1)!==empty)
  const stable = await version()
  const slider = panel.getByRole('slider')
  const seek = seconds=>slider.evaluate((el,time)=>{
    el.value = time
    el.dispatchEvent(new Event('input',{bubbles:true}))
  },seconds)
  const start = await pixels(2)
  await seek(1.25)
  const pose = await pixels(2)
  assert.ok(pose!==start)
  await seek(3)
  assert.ok(await pixels(2)!==pose)
  await seek(1.25)
  assert.ok(await pixels(2)===pose)
  await seek(0)
  assert.ok(await pixels(2)===start)
  await click('Play')
  await page.waitForFunction(()=>document.querySelector('.asset-lab input').valueAsNumber>.1)
  await click('Pause')
  assert.ok(await pixels(2)!==start)
  assert.equal(await version(),stable)
  assert.ok(await pixels(0)===loaded)
  await page.addScriptTag({content:axe.source})
  assert.deepEqual(await page.evaluate(async ()=>(await axe.run('.asset-lab')).violations.map(v=>v.id)),[])
  await page.setViewportSize({width:360,height:740})
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth))
  await click('Play')
  await page.locator('#restart').click()
  await panel.getByText('idle',{exact:true}).waitFor()
  await page.locator('a[href="#paint"]').click()
  await panel.waitFor({state:'detached'})
  assert.deepEqual(errors,[])
})

test('CanvasPaint uses pixel dimensions, invalidates a touched tile and honors both transforms',async t=>{
  const browser = await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page = await browser.newPage()
  await page.route('**/*',route=>{
    const url = new URL(route.request().url())
    if (url.origin!=='https://palka.test') return route.abort()
    return route.fulfill({path:'.'+url.pathname})
  })
  await page.goto('https://palka.test/index.html#assets')
  const probe = await page.evaluate(async ()=>{
    const {Assets} = await import('palka/assets')
    const {CanvasPaint} = await import('palka/canvas-paint')
    const {PatternPaint,ImagePaint} = await import('palka/paint')
    const {Matrix} = await import('palka/geometry')
    const source = new OffscreenCanvas(20,10)
    const brush = source.getContext('2d')
    brush.fillStyle = 'red'
    brush.fillRect(0,0,10,10)
    brush.fillStyle = 'blue'
    brush.fillRect(10,0,10,10)
    const assets = new Assets(), paints = new CanvasPaint({assets})
    const ctx = new OffscreenCanvas(120,100).getContext('2d')
    const tile = new PatternPaint({asset:'tile',width:40,height:20})
    const image = new ImagePaint({asset:'tile',fit:'contain'})
    const box = {x:0,y:0,width:80,height:80}
    const draw = (paint,positions)=>{
      ctx.clearRect(-200,-200,400,400)
      const native = paints.resolve(ctx,paint,box)
      if (!native) return 'missing'
      ctx.fillStyle = native
      ctx.fillRect(0,0,80,80)
      return positions.map(([x,y])=>{
        const [r,g,b,a] = ctx.getImageData(x,y,1,1).data
        return !a ? '.' : r>240 ? 'r' : b>240 ? 'b' : g>240 ? 'g' : '?'
      }).join('')
    }
    const line = [[10,10],[30,10],[50,10],[70,10]]
    const result = [draw(tile,line)]
    assets.register('tile',source)
    result.push(draw(tile,line))
    result.push(draw(image,[[10,5],[10,25],[70,25],[70,65]]))
    result.push(draw(tile.with({repeat:'no-repeat'}),line))
    result.push(draw(tile.with({space:'bounds',width:.5,height:.25}),line))
    ctx.save()
    ctx.translate(100,0)
    ctx.scale(-1,1)
    result.push(draw(tile.with({transform:Matrix.translation(20,0)}),[[90,10],[70,10]]))
    ctx.restore()
    result.push(draw(tile.with({transform:Matrix.rotation(Math.PI/2)}),[[10,10],[10,30]]))
    brush.fillStyle = '#0f0'
    brush.fillRect(0,0,20,10)
    assets.touch('tile')
    result.push(draw(tile,line))
    assets.remove('tile')
    result.push(draw(tile,line))
    // Different CSS and intrinsic sizes expose an incorrect width/height lookup.
    // Probe opaque interiors, independent of platform-specific edge filtering.
    const fixture = document.createElement('canvas')
    fixture.width = 20
    fixture.height = 10
    const pixels = fixture.getContext('2d')
    pixels.fillStyle = 'red'
    pixels.fillRect(0,0,10,10)
    pixels.fillStyle = 'blue'
    pixels.fillRect(10,0,10,10)
    const png = new Image(1,1)
    png.src = fixture.toDataURL()
    await png.decode()
    const samples = [[10,5],[10,30],[70,50],[70,75]]
    assets.register('tile',png)
    result.push(draw(image,samples))
    assets.register('tile',await createImageBitmap(png),b=>b.close())
    result.push(draw(image,samples))
    assets.dispose()
    return result
  })
  assert.deepEqual(probe,['missing','rbrb','.rb.','rb..','rbrb','br','rb','gggg','missing','.rb.','.rb.'])
})
