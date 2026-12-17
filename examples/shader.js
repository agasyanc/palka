import { observeSurface } from 'palka/dom'
import { createRenderer, ribbons } from './shader-renderer.js'

export function mountShader(host) {
  const panel = document.createElement('div')
  panel.className = 'demo shader-lab'
  host.append(panel)
  panel.innerHTML = `
    <div class="actions">
      <label>Rendering <select name="mode"><option value="direct">Direct</option><option value="texture">Shared texture</option></select></label>
      <label>Shapes <select name="count"><option>2</option><option selected>8</option><option>32</option><option>128</option></select></label>
      <label>Detail <select name="detail"><option value="1">Light</option><option selected value="8">Dense</option></select></label>
    </div>
    <canvas width="1024" height="512" role="img" aria-label="Animated ribbons clipped to circles, squares and flowers"></canvas>
    <div class="actions">
      <button type="button">Play</button>
      <label>Time <input type="range" min="0" max="8" step=".01" value="0" name="time"></label>
      <label>Scale <input type="range" min="1" max="7" step=".1" value="3" name="scale"></label>
    </div>
    <div role="status"></div>`
  const [mode,count,detail] = panel.querySelectorAll('select')
  const [time,scale] = panel.querySelectorAll('input')
  const button = panel.querySelector('button')
  const status = panel.querySelector('[role=status]')
  const canvas = panel.querySelector('canvas')
  const gl = canvas.getContext('webgl2',{alpha:false,antialias:false})
  let renderer, frame, start, paint
  function tileSize(cols) {
    return Math.max(1,Math.ceil(canvas.width/cols))
  }
  function draw() {
    const cols = Math.sqrt(2*Number(count.value))
    renderer.render(paint,time.valueAsNumber,mode.value,cols,cols/2,tileSize(cols))
  }
  function stop() {
    cancelAnimationFrame(frame)
    frame = undefined
    button.textContent = 'Play'
  }
  function tick(now) {
    time.value = (Math.max(0,now-start)/1000)%8
    draw()
    frame = requestAnimationFrame(tick)
  }
  function update() {
    paint = ribbons(Number(detail.value)).withParameter('scale',scale.valueAsNumber)
    const cell = tileSize(Math.sqrt(2*Number(count.value)))
    status.textContent = mode.value==='texture'
      ? 'Two passes · one '+cell+' × '+cell+' RGBA8 tile per frame · '+(cell*cell/256).toFixed(1)+' KiB'
      : 'One pass · shade each shape directly'
    draw()
  }
  function unavailable(message) {
    stop()
    for (const control of panel.querySelectorAll('button,input,select')) control.disabled = true
    status.textContent = message
  }
  function ready() {
    for (const control of panel.querySelectorAll('button,input,select')) control.disabled = false
    update()
  }
  let disconnect
  try {
    if (!gl) throw Error('This example requires WebGL 2.')
    renderer = createRenderer(gl,{
      onLost:()=>unavailable('WebGL context lost. Waiting for recovery.'),
      onRestored:ready,
      onError:error=>unavailable(error.message)
    })
    ready()
    disconnect = observeSurface(canvas,size=>{
      renderer.surface.resize(size,{css:false})
      if (renderer.surface.device.available) update()
    })
  } catch (error) {
    renderer?.dispose()
    unavailable(error.message)
  }
  button.onclick = ()=>{
    if (frame!==undefined) return stop()
    start = performance.now()-time.valueAsNumber*1000
    button.textContent = 'Pause'
    frame = requestAnimationFrame(tick)
  }
  time.oninput = ()=>{ stop(); draw() }
  mode.onchange = count.onchange = detail.onchange = scale.oninput = update
  return ()=>{
    stop()
    disconnect?.()
    renderer?.dispose()
    panel.remove()
  }
}
