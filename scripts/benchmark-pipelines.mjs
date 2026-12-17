import { chromium } from 'playwright-core'

const browser = await chromium.launch({channel:'chrome'})
try {
  const page = await browser.newPage()
  await page.route('https://palka.test/**',route=>route.fulfill({path:'.'+new URL(route.request().url()).pathname}))
  await page.goto('https://palka.test/index.html#history')
  const result = await page.evaluate(async ()=>{
    const {makeScene,frame,canvasPass,webglPass} = await import('/examples/pipelines.js')
    const {surfaceMetrics} = await import('palka/dom')
    const size = 768
    const ctx = document.createElement('canvas').getContext('2d',{alpha:false})
    const gl = document.createElement('canvas').getContext('webgl2',{alpha:false,antialias:true})
    if (!gl) throw Error('WebGL 2 unavailable')
    const gpu = webglPass(gl), cpu = canvasPass(ctx)
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    const bytes = new Uint8Array(4)
    const rows = []
    for (const pass of [gpu,cpu]) pass.surface.resize(surfaceMetrics(size,size))
    for (const n of [1,10,30]) {
      const scene = makeScene(n,n)
      for (const mode of n===1 ? ['full'] : ['full','zoom','culled']) {
        const cropped = mode!=='full'
        const zoom = size/(320*n)*(cropped ? 4 : 1)
        const views = Array.from({length:4},(_,i)=>frame(size,size,zoom,i*.25/zoom,mode!=='zoom'))
        function measure(pass) {
          const start = performance.now()
          let draws
          for (const view of views) draws = pass.draw(scene,view)
          if (pass===gpu) gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
          else ctx.getImageData(0,0,1,1)
          return {draws,ms:(performance.now()-start)/views.length}
        }
        const data = new Map([[cpu,[]],[gpu,[]]])
        let draws
        for (let i=0;i<14;i++) {
          const pair = []
          for (const pass of i%2 ? [cpu,gpu] : [gpu,cpu]) {
            const result = measure(pass)
            pair.push(result.draws)
            if (i>=3) data.get(pass).push(result.ms)
          }
          if (pair[0]!==pair[1]) throw Error('Different draw counts')
          draws = pair[0]
        }
        const median = pass=>Number(data.get(pass).sort((a,b)=>a-b)[5].toFixed(3))
        rows.push({mode,panes:n*n*12,draws,canvas:median(cpu),webgl:median(gpu)})
      }
      scene.dispose()
    }
    gpu.dispose()
    return {renderer,rows}
  })
  console.log(browser.version(),result.renderer)
  console.table(result.rows)
} finally {
  await browser.close()
}
