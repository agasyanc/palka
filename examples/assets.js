import { Assets } from 'palka/assets'

// The source is independent of the renderer's working surface and clock.
export class Waves {
  draw(ctx,time) {
    const {width,height} = ctx.canvas
    const phase = time * Math.PI / 2
    ctx.fillStyle = '#211852'
    ctx.fillRect(0,0,width,height)
    const colors = ['#5536cb','#9172fb','#f084c2','#ff9678','#ffdb75']
    for (let i=0;i<colors.length;i++) {
      ctx.beginPath()
      ctx.moveTo(0,height)
      for (let x=0;x<=width;x+=2) {
        const a = x/width*Math.PI*2
        const wave = .12*Math.sin(a+phase+i*.55)+.05*Math.cos(2*a-phase)
        ctx.lineTo(x,height*(.25+i*.145+wave))
      }
      ctx.lineTo(width,height)
      ctx.fillStyle = colors[i]
      ctx.fill()
    }
  }
}

export function mountAssets(host) {
  host.innerHTML = `<section class="demo asset-lab" aria-label="Asset sources">
    <article>
      <h2>Image</h2>
      <canvas width="480" height="300" aria-label="Palka logo"></canvas>
      <div class="actions"><button type="button" data-load>Load PNG</button><output></output></div>
    </article>
    <article>
      <h2>Bitmap</h2>
      <canvas width="480" height="300" aria-label="Editable bitmap" tabindex="0"></canvas>
      <div class="actions"><button type="button" data-stamp>Stamp</button><button type="button" data-clear>Clear</button><output></output></div>
    </article>
    <article>
      <h2>Texture</h2>
      <canvas width="480" height="300" aria-label="Procedural waves"></canvas>
      <div class="actions"><button type="button" data-play>Play</button>
        <input aria-label="Texture time" type="range" min="0" max="4" step="0.01" value="0">
        <span>0.00 s</span>
      </div>
    </article>
    <p>Load the image on demand. Draw on the bitmap or press Stamp. Scrub the waves to render any frame again.</p>
  </section>`
  const panel = host.querySelector('.asset-lab')
  const [image,bitmap,texture] = [...panel.querySelectorAll('canvas')].map(c=>c.getContext('2d'))
  const [state,version] = panel.querySelectorAll('output')
  const load = panel.querySelector('[data-load]')
  const play = panel.querySelector('[data-play]')
  const time = panel.querySelector('input')
  const clock = panel.querySelector('span')
  const assets = new Assets()
  const pixels = new OffscreenCanvas(480,300)
  const brush = pixels.getContext('2d')
  const palette = ['#ff7657','#ffcf54','#6f4ce1','#35bba3']
  let mark = 0, pointer = null, previous, frame = null

  // The store owns the decoded bitmap.
  assets.lazy('logo',async signal=>{
    const response = await fetch(new URL('../docs/assets/palka-light.png',import.meta.url),{signal})
    if (!response.ok) throw Error('Image request failed')
    return createImageBitmap(await response.blob())
  },value=>value.close())
  assets.register('drawing',pixels)
  assets.register('waves',new Waves())

  function render(id) {
    const asset = assets.get(id)
    if (id === 'logo') {
      state.textContent = asset.state
      load.textContent = {idle:'Load PNG',loading:'Cancel',ready:'Unload',error:'Retry'}[asset.state]
      image.clearRect(0,0,480,300)
      if (asset.state === 'ready') {
        const h = 416*asset.value.height/asset.value.width
        image.drawImage(asset.value,32,(300-h)/2,416,h)
      } else {
        image.fillStyle = '#514d63'
        image.textAlign = 'center'
        image.font = '26px system-ui'
        image.fillText(asset.state === 'error' ? 'Image unavailable' : 'PNG',240,160)
      }
    } else if (id === 'drawing') {
      bitmap.clearRect(0,0,480,300)
      bitmap.drawImage(asset.value,0,0)
      version.textContent = 'v'+asset.version
    } else if (id === 'waves') {
      asset.value.draw(texture,time.valueAsNumber)
      clock.textContent = time.valueAsNumber.toFixed(2)+' s'
    }
  }
  const stop = assets.watch(render)
  render('logo')
  render('waves')
  load.onclick = ()=>{
    const current = assets.get('logo')
    if (current.state === 'loading') assets.cancel('logo')
    else if (current.state === 'ready') assets.unload('logo')
    else assets.load('logo').catch(()=>{}) // The change listener displays failure or cancellation.
  }

  function paint(x,y) {
    const c = palette[mark%palette.length]
    brush.fillStyle = brush.strokeStyle = c
    brush.beginPath()
    if (previous) {
      brush.lineWidth = 38
      brush.lineCap = 'round'
      brush.moveTo(previous.x,previous.y)
      brush.lineTo(x,y)
      brush.stroke()
    } else {
      brush.arc(x,y,19,0,2*Math.PI)
      brush.fill()
    }
    assets.touch('drawing')
  }
  function stamp() {
    if (pointer !== null) return
    paint(70+mark*83%340,150-75*Math.sin(mark*1.35))
    mark++
  }
  for (let i=0;i<5;i++) stamp()
  panel.querySelector('[data-stamp]').onclick = stamp
  panel.querySelector('[data-clear]').onclick = ()=>{
    if (pointer !== null) return
    brush.clearRect(0,0,480,300)
    mark = 0
    assets.touch('drawing')
  }
  const canvas = bitmap.canvas
  function dab(e) {
    const r = canvas.getBoundingClientRect()
    const x = (e.clientX-r.left)*480/r.width, y = (e.clientY-r.top)*300/r.height
    paint(x,y)
    previous = {x,y}
  }
  canvas.onkeydown = e=>{
    if (e.key==='Enter' || e.key===' ') { e.preventDefault(); stamp() }
  }
  canvas.onpointerdown = e=>{
    if (pointer !== null || e.button !== 0 || !e.isPrimary) return
    pointer = e.pointerId
    canvas.setPointerCapture(pointer)
    dab(e)
  }
  canvas.onpointermove = e=>{ if (e.pointerId === pointer) dab(e) }
  canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = e=>{
    if (e.pointerId !== pointer) return
    pointer = null
    previous = null
    mark++
  }
  function pause() {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    play.textContent = 'Play'
  }
  time.oninput = ()=>{ pause(); render('waves') }
  play.onclick = ()=>{
    if (frame !== null) { pause(); return }
    const start = performance.now()-time.valueAsNumber*1000
    play.textContent = 'Pause'
    function tick(now) {
      time.value = Math.max(0,now-start)/1000%4
      render('waves')
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }
  return ()=>{
    pause()
    stop()
    assets.dispose()
    panel.remove()
  }
}
