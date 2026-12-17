import { chromium } from 'playwright-core'

// Optionally pass a previous self-contained shader-renderer.js for interleaved comparison.
const baseline = process.argv[2]
const browser = await chromium.launch({channel:'chrome'})
try {
  const page = await browser.newPage()
  await page.route('**/*',route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://palka.test') return route.abort()
    if (baseline && url.pathname==='/baseline.js') return route.fulfill({path:baseline})
    return route.fulfill({path:'.'+url.pathname})
  })
  await page.goto('https://palka.test/index.html#history')
  const result = await page.evaluate(async compare => {
    const {createRenderer,ribbons} = await import('/examples/shader-renderer.js')
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2',{alpha:false,antialias:false})
    if (!gl) throw Error('WebGL 2 unavailable')
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const gpu = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const {render,dispose} = createRenderer(gl)
    const previous = compare && (await import('/baseline.js')).createRenderer(gl)
    const cell = 128, batch = 4, results = []
    const pixel = new Uint8Array(4)
    const sync = ()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    async function measure(run) {
      if (!timer) {
        const start = performance.now()
        run()
        sync()
        return (performance.now()-start)/batch
      }
      const query = gl.createQuery()
      gl.beginQuery(timer.TIME_ELAPSED_EXT,query)
      run()
      gl.endQuery(timer.TIME_ELAPSED_EXT)
      gl.flush()
      while (!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)) {
        if (gl.isContextLost()) throw Error('Context lost')
        await new Promise(resolve=>setTimeout(resolve,2))
      }
      const elapsed = gl.getQueryParameter(query,gl.QUERY_RESULT)
      gl.deleteQuery(query)
      if (gl.getParameter(timer.GPU_DISJOINT_EXT) || !elapsed) return null
      return elapsed/1e6/batch
    }
    for (const detail of [1,8]) for (const [cols,rows] of [[1,1],[4,2],[8,4],[16,8]]) {
      canvas.width = cell*cols
      canvas.height = cell*rows
      const paint = ribbons(detail)
      const times = {direct:[], texture:[]}
      if (compare) Object.assign(times,{oldDirect:[],oldTexture:[]})
      function run(key,i) {
        const draw = key.startsWith('old') ? previous.render : render
        const mode = key.toLowerCase().endsWith('texture') ? 'texture' : 'direct'
        for (let j=0;j<batch;j++) draw(paint,(i*batch+j)/60,mode,cols,rows,cell)
      }
      for (const mode of Object.keys(times)) run(mode,0)
      sync()
      for (let i=0,attempt=0;i<15;attempt++) {
        if (attempt>40) throw Error('Unstable GPU timer')
        const pair = {}
        const order = Object.keys(times)
        if (attempt%2) order.reverse()
        for (const mode of order)
          pair[mode] = await measure(()=>run(mode,i))
        if (Object.values(pair).every(Boolean)) {
          for (const mode of Object.keys(times)) times[mode].push(pair[mode])
          i++
        }
      }
      const median = list=>Number(list.sort((a,b)=>a-b)[7].toFixed(4))
      results.push({detail,count:cols*rows,...Object.fromEntries(Object.entries(times).map(([k,v])=>[k,median(v)]))})
    }
    if (compare) previous.dispose()
    dispose()
    return {gpu,timer:timer?'GPU ms':'wall ms including readback',results}
  },Boolean(baseline))
  console.log(result.gpu,result.timer)
  console.table(result.results)
} finally {
  await browser.close()
}
