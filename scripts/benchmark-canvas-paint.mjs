// Run after npm run build. Keep the pre-registry Studio resolver as the baseline.
import { chromium } from 'playwright-core'

const browser = await chromium.launch({channel:'chrome'})
try {
  const page = await browser.newPage()
  await page.route('**/*',route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://palka.test') return route.abort()
    return route.fulfill({path:'.'+url.pathname})
  })
  await page.goto('https://palka.test/index.html#studio')
  console.log(browser.version())
  console.table(await page.evaluate(async () => {
    const {CanvasPaint} = await import('palka/canvas-paint')
    const {SolidPaint, LinearGradient, RadialGradient, ConicGradient} = await import('palka/paint')
    function canvasPaint(ctx,paint,node) {
      if (paint instanceof SolidPaint) return paint.color.toRgbaString()
      const box = paint.space === 'bounds' ? node.bbox : null
      const xy = p => box ? [box.x+p.x*box.width,box.y+p.y*box.height] : [p.x,p.y]
      const stops = paint.orderedStops()
      const last = () => stops[stops.length-1].color.toRgbaString()
      let gradient
      if (paint instanceof LinearGradient) {
        const a = xy(paint.start), b = xy(paint.end)
        if (a[0] === b[0] && a[1] === b[1]) return last()
        gradient = ctx.createLinearGradient(...a,...b)
      } else if (paint instanceof RadialGradient) {
        const radius = paint.radius * (box ? Math.min(box.width,box.height) : 1)
        if (!radius) return last()
        gradient = ctx.createRadialGradient(...xy(paint.focal),0,...xy(paint.center),radius)
      } else if (paint instanceof ConicGradient) {
        gradient = ctx.createConicGradient(paint.angle,...xy(paint.center))
      } else return null
      for (const stop of stops) gradient.addColorStop(stop.offset,stop.color.toRgbaString())
      return gradient
    }

    const ctx = document.createElement('canvas').getContext('2d')
    const count = 10000
    const box = {x:-10,y:15,width:120,height:60}
    const stops = [{offset:0,color:'#00f'},{offset:.5,color:'#fff'},{offset:1,color:'#f00'}]
    const center = {x:.5,y:.5}
    const solid = new SolidPaint('#09f')
    const ramp = new LinearGradient({start:{x:0,y:0},end:{x:1,y:0},stops})
    const local = ramp.with({space:'local'})
    const radial = new RadialGradient({center,radius:.5,stops})
    const conic = new ConicGradient({center,stops})
    function measure(make, cold=false) {
      const nodes = Array.from({length:count},(_,i)=>make(i))
      const results = [[],[]]
      let paints = new CanvasPaint()
      const methods = [n=>canvasPaint(ctx,n.paint,n),n=>paints.resolve(ctx,n.paint,
        n.paint instanceof SolidPaint || n.paint.space==='local' ? null : n.bbox)]
      for (let round=0;round<18;round++) {
        if (cold) paints = new CanvasPaint()
        for (const index of round%2 ? [0,1] : [1,0]) {
          const method = methods[index]
          const start = performance.now()
          for (const node of nodes) if (!method(node)) throw Error('Missing source')
          const elapsed = performance.now()-start
          if (round>=3) results[index].push(elapsed)
        }
      }
      const [before,after] = results.map(values=>+values.sort((a,b)=>a-b)[7].toFixed(2))
      return {before,after}
    }
    const unique = i=>({paint:ramp.with({end:{x:1+i/count,y:0}}),bbox:box})
    return {
      solid:measure(()=>({paint:solid,bbox:box})),
      local:measure(()=>({paint:local,bbox:box})),
      bounds:measure(()=>({paint:ramp,bbox:box})),
      radial:measure(()=>({paint:radial,bbox:box})),
      conic:measure(()=>({paint:conic,bbox:box})),
      alternating:measure(i=>({paint:ramp,bbox:{...box,width:100+i%2}})),
      varying:measure(i=>({paint:ramp,bbox:{...box,width:100+i}})),
      uniqueWarm:measure(unique),
      uniqueCold:measure(unique,true)
    }
  }))
} finally { await browser.close() }
