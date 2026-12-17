import { Scene, SceneNode, Renderer } from 'palka/scene'
import { Point, Rectangle } from 'palka/geometry'
import { Camera, clipMatrix } from 'palka/camera'
import { CanvasPipeline } from 'palka/canvas-pipeline'
import { CanvasSurface } from 'palka/canvas'
import { WebGLDevice, WebGLSurface } from 'palka/webgl'
import { WebGLPipeline, WebGLRenderContext } from 'palka/webgl-pipeline'
import { observeSurface } from 'palka/dom'

const colors = ['#ff784d','#ffac50','#ffdf80','#cbef98','#54e7bc','#24c9d8',
  '#429bfe','#6775fb','#946aff','#cb6bff','#ff66ad','#ff6068']

class Fan extends SceneNode {
  // All tips fit within the pivot offset plus half the pane diagonal.
  get bbox() { return new Rectangle(-140,-140,280,280) }
}

class Pane extends SceneNode {
  constructor(color) {
    super()
    this.color = color
    this.rgb = [1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255)
    this.opacity = .85
    this.scale = new Point(106,54)
  }
  get bbox() { return new Rectangle(-.5,-.5,1,1) }
}

export function makeScene(columns = 3, rows = 1) {
  const scene = new Scene(new SceneNode())
  for (let y=0;y<rows;y++) for (let x=0;x<columns;x++) {
    const group = new Fan()
    group.position = new Point(320*(x-(columns-1)/2),320*(y-(rows-1)/2))
    group.opacity = .8
    for (let i=0;i<12;i++) {
      const arm = new SceneNode()
      arm.rotation = i*Math.PI/6
      const pane = new Pane(colors[(i+4*x+2*y)%colors.length])
      pane.position = new Point(77,0)
      pane.rotation = .63
      arm.add(pane,true)
      group.add(arm,true)
    }
    scene.add(group,true)
  }
  scene.root.updateWorldMatrix()
  return scene
}

export function frame(width,height,zoom,pan=0,cull=true) {
  const camera = new Camera({zoom,pan:new Point(width/2-pan*zoom,height/2)})
  return {width,height,zoom,matrix:camera.matrix,rect:cull ? camera.visibleRect(width,height) : null}
}

const options = {
  opacity:(_,node)=>node.opacity ?? 1,
  visible({view},node) {
    if (!view.rect || !(node instanceof Fan || node instanceof Pane)) return true
    return view.rect.intersects(node.world_bbox)
  }
}

class CanvasPane extends Renderer {
  render({ctx},node) {
    ctx.fillStyle = node.color
    ctx.fillRect(-.5,-.5,1,1)
    this.count++
  }
}

export function canvasPass(ctx) {
  const surface = new CanvasSurface(ctx)
  const pipeline = new CanvasPipeline(options)
  const renderer = new CanvasPane()
  pipeline.register(Pane,renderer)
  return {
    surface,
    draw(scene,view) {
      renderer.count = 0
      pipeline.render({ctx:surface.beginFrame(view.matrix,'#11152a'),view},scene.root)
      return renderer.count
    }
  }
}

const vertex = `#version 300 es
uniform mat3 projection;
void main(){
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) - .5;
  gl_Position = vec4((projection * vec3(p,1.)).xy,0.,1.);
}`
const fragment = `#version 300 es
precision highp float;
uniform vec4 color;
out vec4 pixel;
void main(){ pixel = color; }`

class GLPane extends Renderer {
  projection = new Float32Array(9)
  constructor(device) {
    super()
    const {gl} = device
    this.program = device.createProgram({vertex,fragment})
    this.transform = gl.getUniformLocation(this.program,'projection')
    this.color = gl.getUniformLocation(this.program,'color')
  }
  render({device,view,matrix,opacity},node) {
    const {gl} = device
    gl.uniformMatrix3fv(this.transform,false,clipMatrix(matrix,view.width,view.height,this.projection))
    const [r,g,b] = node.rgb
    gl.uniform4f(this.color,r*opacity,g*opacity,b*opacity,opacity)
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    this.count++
  }
}

export function webglPass(gl,changed=()=>{}) {
  const pipeline = new WebGLPipeline(options)
  let renderer
  function init() {
    renderer = new GLPane(device)
    pipeline.register(Pane,renderer)
  }
  const device = new WebGLDevice(gl,{
    onLost:changed,
    onRestored(){ init(); changed() }
  })
  const surface = new WebGLSurface(device)
  try { init() } catch (error) { device.dispose(); throw error }
  return {
    surface,
    draw(scene,view) {
      if (!device.available) return null
      surface.bind()
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
      gl.clearColor(17/255,21/255,42/255,1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(renderer.program)
      renderer.count = 0
      pipeline.render(new WebGLRenderContext(device,view,surface.metrics),scene.root)
      return renderer.count
    },
    dispose:()=>device.dispose()
  }
}

export function mountPipelines(host) {
  const panel = document.createElement('div')
  panel.className = 'demo pipelines'
  panel.innerHTML = `
    <div class="passes">
      <figure><figcaption>Canvas 2D</figcaption><canvas aria-label="Canvas rendering of overlapping panes" role="img"></canvas></figure>
      <figure><figcaption>WebGL 2</figcaption><canvas aria-label="WebGL rendering of the same panes" role="img"></canvas></figure>
    </div>
    <div class="passes">
      <label>Rotation <input name="angle" type="range" min="-180" max="180" value="0"></label>
      <label>Opacity <input name="alpha" type="range" min="0" max="100" value="80"></label>
      <label>Pan <input name="pan" type="range" min="-320" max="320" value="0"></label>
      <label>Zoom <input name="zoom" type="range" min="25" max="200" value="100"></label>
    </div>
    <div class="actions">
      <button type="button">Reverse order</button>
      <label><input name="cull" type="checkbox" checked> Cull offscreen panes</label>
      <output></output>
    </div>`
  host.append(panel)
  const [a,b] = panel.querySelectorAll('canvas')
  const [angle,alpha,pan,zoom,cull] = panel.querySelectorAll('input')
  const status = panel.querySelector('output')
  const scene = makeScene()
  const canvas = canvasPass(a.getContext('2d',{alpha:false}))
  const gl = b.getContext('webgl2',{alpha:false,antialias:true})
  let gpu, view
  try { if (gl) gpu = webglPass(gl,draw) } catch (error) { console.warn(error) }
  function draw() {
    if (!view) return
    const count = canvas.draw(scene,view)
    const other = gpu?.draw(scene,view)
    status.textContent = 'Canvas '+count+' · WebGL '+(other ?? 'unavailable')
  }
  function update() {
    const {width,height} = canvas.surface.metrics
    if (!width || !height) return
    view = frame(width,height,width/320*zoom.valueAsNumber/100,pan.valueAsNumber,cull.checked)
    draw()
  }
  angle.oninput = ()=>{
    for (const group of scene.root.children) group.rotate(angle.valueAsNumber*Math.PI/180-group.rotation)
    scene.root.updateWorldMatrix()
    draw()
  }
  alpha.oninput = ()=>{
    for (const group of scene.root.children) group.opacity = alpha.valueAsNumber/100
    draw()
  }
  panel.querySelector('button').onclick = ()=>{
    for (const group of scene.root.children)
      for (const child of [...group.children]) group.insertAt(0,child)
    draw()
  }
  pan.oninput = zoom.oninput = cull.onchange = update
  const stop = observeSurface(a,size=>{
    canvas.surface.resize(size,{css:false})
    gpu?.surface.resize(size,{css:false})
    update()
  })
  return ()=>{ stop(); gpu?.dispose(); scene.dispose(); panel.remove() }
}
