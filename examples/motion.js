import { Curve, EvaluationContext, Expression, PropertyAddress, Track } from 'palka/animation'
import { Point } from 'palka/geometry'
import { Motion, velocityAt } from 'palka/motion'
import { Property, ValueType } from 'palka/properties'

export const duration = 4
const from = new Point(68,139), to = new Point(698,100)
const path = Motion.cubic(new Point(200,-315), new Point(-215,260))
const point = new ValueType('point')
const plane = Object.freeze({ position: from, rotation: 0 })
const address = (id, type) => new PropertyAddress('plane', new Property(id, type, item => item[id]))
const position = address('position', point)
const rotation = address('rotation', ValueType.number)
const velocity = address('velocity', point)

// Smooth steps with zero slope at each join, including a flat rest or a return leg.
function phases(values) {
  function sample(t, slope) {
    const index = values.findIndex(([end]) => t <= end)
    const [a, start] = values[index-1] ?? [0,0]
    const [b, end] = values[index]
    const u = (t-a)/(b-a)
    return slope ? (end-start)*6*u*(1-u)/(b-a) : start+(end-start)*u*u*(3-2*u)
  }
  return new Curve(t => sample(t,false), t => sample(t,true))
}

const profiles = {
  Ease: Curve.easeInOut,
  Stop: phases([[.375,.5],[.625,.5],[1,1]]),
  Reverse: phases([[.375,.75],[.625,.25],[1,1]]),
  Overshoot: Curve.bezier(1/3,1.5,2/3,1)
}

// The orientation policy belongs to this example. No previous frame is required.
export function flight(profile) {
  const curve = profiles[profile]
  const track = new Track(position, [
    { time: 0, value: from, curve, interpolator: path }, { time: duration, value: to }
  ])
  const speedVector = {
    address: velocity,
    sample(time) {
      const v = velocityAt(track,time,{ step: .001 })
      // Treat roundoff at a turning point as rest in both the plot and the plane.
      return v && v.length() < 1e-8 ? Point.zero() : v
    }
  }
  const orient = new Expression(rotation, (base, frame) => {
    if (frame.environment === 'Fixed') return base
    const v = frame.read(velocity,plane)
    if (frame.environment === 'Travel' && v && v.length() > 0) return base + v.angle()
    const tangent = path.tangent(from,to,curve.evaluate(frame.time/duration))
    return base + (tangent?.angle() ?? 0)
  })
  const context = new EvaluationContext(0,[track,speedVector],{ expressions: [orient], environment: 'Travel' })
  function at(time, facing = 'Travel') {
    const frame = context.at(time,facing)
    const v = frame.read(velocity,plane)
    const progress = curve.evaluate(time/duration)
    const tangent = path.tangent(from,to,progress)
    const speed = v?.length() ?? 0
    return {
      time, progress, speed, position: frame.read(position,plane), angle: frame.read(rotation,plane),
      state: speed === 0 ? 'Stopped' : v.dot(tangent) < 0 ? 'Returning' : 'Forward'
    }
  }
  // 100 Hz includes the pause boundaries, both reversals and the overshoot peak.
  const graph = Array.from({length:401},(_,i) => {
    const time = i/100
    return { time, speed: context.at(time).read(velocity,plane).length() }
  })
  return { at, graph }
}

export function mountMotion(host) {
  const {p0,p1,p2,p3} = path.segment(from,to)
  const xy = p => p.x + ',' + p.y
  const route = 'M' + xy(p0) + 'C' + [p1,p2,p3].map(xy).join(' ')
  host.innerHTML = `
    <section class="demo flight" aria-label="Motion and orientation">
      <div class="flight-bar">
        <div role="group" aria-label="Motion profile">
          ${Object.keys(profiles).map(name=>'<button type="button" data-profile="'+name+'">'+name+'</button>').join('')}
        </div>
        <label>Face <select><option>Travel</option><option>Path</option><option>Fixed</option></select></label>
      </div>
      <svg class="flight-map" viewBox="0 0 800 220" role="img" aria-label="Paper plane on an S-shaped flight path">
        <path d="${route}" fill="none" stroke="#9589c5" stroke-width="3" stroke-dasharray="6 7"/>
        <path class="flight-extra" d="M${xy(to)} L${xy(path.mix(from,to,1.08))}" stroke="#c05221" stroke-width="3"/>
        ${[from,to].map(p=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="7" stroke="#634abc" stroke-width="4" fill="white"/>').join('')}
        <g class="flight-plane" stroke-linejoin="round">
          <path d="M34 0 L-25 -22 L-14 0 L-25 22Z" fill="#6044cc" stroke="white" stroke-width="5"/>
          <path d="M34 0 L-14 0 L-25 22Z" fill="#352378"/>
          <path d="M34 0 L-14 0 L-20 8Z" fill="#b9acff"/>
        </g>
      </svg>
      <div class="flight-stats" aria-live="off"><strong>Speed <span data-speed></span></strong>
        <span data-peak></span><span data-state></span><span data-angle></span></div>
      <div class="flight-plot">
        <svg viewBox="0 0 800 120" preserveAspectRatio="none" role="img">
          <path d="M0 60H800 M200 0V120 M400 0V120 M600 0V120" stroke="#dcdbe8" fill="none"/>
          <path class="flight-area" fill="#e4dcff" fill-opacity=".72"/>
          <path class="flight-line" fill="none" stroke="#634abc" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
          <path class="flight-cursor" stroke="#b53f17" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
        </svg>
        <i aria-hidden="true"></i>
      </div>
      <div class="flight-ticks" aria-hidden="true"><span>0 s</span><span>1</span><span>2</span><span>3</span><span>4 s</span></div>
      <div class="flight-transport">
        <button type="button" class="flight-play">Play</button>
        <input type="range" min="0" max="${duration}" step="0.01" aria-label="Time in seconds">
        <span data-time></span>
      </div>
    </section>`
  const root = host.querySelector('.flight')
  const $ = selector => root.querySelector(selector)
  const select = $('select'), slider = $('input'), play = $('.flight-play'), plot = $('.flight-plot')
  const buttons = root.querySelectorAll('[data-profile]')
  const plane = $('.flight-plane'), marker = $('i'), cursor = $('.flight-cursor')
  const speedLabel = $('[data-speed]'), stateLabel = $('[data-state]')
  const angleLabel = $('[data-angle]'), timeLabel = $('[data-time]')
  let model, ceiling, time = 2, request, origin
  const y = speed => 118 - 112 * speed/ceiling
  function render(t) {
    time = t
    const {position,angle,speed,state} = model.at(t, select.value)
    const degrees = angle * 180/Math.PI
    plane.setAttribute('transform', 'translate('+xy(position)+') rotate('+degrees+')')
    speedLabel.textContent = speed.toFixed(1)+' u/s'
    stateLabel.textContent = state
    angleLabel.textContent = 'Angle '+Math.round(degrees)+'°'
    timeLabel.textContent = t.toFixed(2)+' s'
    cursor.setAttribute('d','M'+800*t/duration+' 0V120')
    marker.style.left = 100*t/duration+'%'
    marker.style.top = 100*y(speed)/120+'%'
    slider.value = t
    slider.setAttribute('aria-valuetext',t.toFixed(2)+' seconds, '+state+', speed '+speed.toFixed(1)+' units per second')
  }
  function choose(name) {
    model = flight(name)
    for (const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.profile===name))
    $('.flight-extra').style.display = name==='Overshoot' ? '' : 'none'
    ceiling = Math.max(...model.graph.map(p=>p.speed))
    $('[data-peak]').textContent = 'Peak '+ceiling.toFixed(1)+' u/s'
    const line = model.graph.map(p=>800*p.time/duration+','+y(p.speed)).join(' ')
    $('.flight-line').setAttribute('d','M'+line)
    $('.flight-area').setAttribute('d','M'+line+' L800 118 H0 Z')
    $('.flight-plot svg').setAttribute('aria-label',
      name+' speed graph, maximum '+ceiling.toFixed(1)+' units per second')
    render(time)
  }
  function pause() {
    cancelAnimationFrame(request)
    request = undefined
    play.textContent = time === duration ? 'Replay' : 'Play'
  }
  function tick(now) {
    render(Math.max(0,Math.min(duration,(now-origin)/1000)))
    if (time === duration) pause()
    else request = requestAnimationFrame(tick)
  }
  play.onclick = () => {
    if (request !== undefined) return pause()
    if (time === duration) render(0)
    origin = performance.now()-time*1000
    play.textContent = 'Pause'
    request = requestAnimationFrame(tick)
  }
  for (const button of buttons) button.onclick = () => choose(button.dataset.profile)
  select.onchange = () => render(time)
  function seek(t) {
    render(t)
    pause()
  }
  slider.oninput = () => seek(slider.valueAsNumber)
  function scrub(event) {
    const rect = plot.getBoundingClientRect()
    seek(Math.max(0,Math.min(duration,Math.round(duration*(event.clientX-rect.left)/rect.width*100)/100)))
  }
  plot.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return
    plot.setPointerCapture(event.pointerId)
    scrub(event)
  }
  plot.onpointermove = event => { if (plot.hasPointerCapture(event.pointerId)) scrub(event) }
  choose('Reverse')
  return () => {
    pause()
    root.remove()
  }
}
