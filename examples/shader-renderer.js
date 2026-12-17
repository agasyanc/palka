import { WebGLDevice, WebGLSurface } from 'palka/webgl'
import { ShaderPaint } from 'palka/paint'

export function ribbons(detail = 6) {
  return new ShaderPaint({shader:'ribbons', parameters:{detail, scale:3}})
}

const vertex = `#version 300 es
uniform ivec2 grid;
out vec2 uv;
flat out int shape;
void main(){
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  shape = gl_InstanceID % 3;
  ivec2 cell = ivec2(gl_InstanceID % grid.x, gl_InstanceID / grid.x);
  gl_Position = vec4((vec2(cell)+uv)/vec2(grid)*2.-1.,0.,1.);
}`

const header = `#version 300 es
precision highp float;
in vec2 uv;
flat in int shape;
out vec4 pixel;
`

const effect = `
uniform float phase, scale;
uniform int detail;
uniform mat3 inversePaint;
vec3 ribbons(){
  vec2 p = ((inversePaint * vec3(uv,1.)).xy - .5) * scale;
  for(int i=1; i<=detail; i++){
    float f = float(i);
    p += .48*sin(f*p.yx + vec2(phase,-phase) + f)/f;
  }
  float h = p.x + .55*p.y + .28*sin(3.*p.y+phase);
  vec3 ink = .52 + .46*cos(h*3. + vec3(.2,2.4,3.8));
  return mix(ink,vec3(1.,.94,.76),smoothstep(.88,1.,cos(h*14.)));
}
`

// Identical clipping and pixel centres for both paths.
const composite = `
void main(){
  vec2 p = abs(uv-.5);
  float d = shape==0 ? length(p)-.46 :
            shape==1 ? length(max(p-.32,0.))-.14 :
            length(p)-.385-.075*cos(6.*atan(p.y,p.x));
  float coverage = 1.-smoothstep(-.5,.5,d/max(fwidth(d),.0001));
  pixel = vec4(mix(vec3(.045,.047,.095),paint(),coverage),1.);
}`

export function createRenderer(gl, {onLost, onRestored, onError} = {}) {
  const device = new WebGLDevice(gl,{
    onLost,
    onRestored() {
      try {
        init()
        onRestored?.()
      } catch (error) {
        dispose()
        if (!onError) throw error
        onError(error)
      }
    }
  })
  const surface = new WebGLSurface(device)
  const dispose = ()=>device.dispose()
  function link(fragment) {
    const program = device.createProgram({vertex,fragment:header+fragment})
    const location = name=>gl.getUniformLocation(program,name)
    return {program, grid:location('grid'), scale:location('scale'), detail:location('detail'),
      phase:location('phase'), matrix:location('inversePaint')}
  }

  let direct, bake, sample, target
  function init() {
    target = undefined
    direct = link(effect+'vec3 paint(){return ribbons();}'+composite)
    bake = link(effect+'void main(){pixel=vec4(ribbons(),1.);}')
    sample = link('uniform sampler2D tile; vec3 paint(){return texture(tile,uv).rgb;}'+composite)
  }
  try {
    init()
  } catch (error) {
    dispose()
    throw error
  }

  function draw(pass,cols,rows) {
    gl.uniform2i(pass.grid,cols,rows)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,cols*rows)
  }

  function render(paint,time,mode,cols,rows,cell) {
    if (!device.available) return
    if (!(paint instanceof ShaderPaint) || paint.shader!=='ribbons' || paint.version!==1 ||
        paint.space!=='bounds' || Object.keys(paint.inputs).length) throw Error('Unsupported shader')
    const {scale,detail} = paint.parameters
    if (!Number.isFinite(scale) || !Number.isInteger(detail) || detail<1 || detail>8)
      throw Error('Invalid ribbons parameters')
    const m = paint.transform.inverted()
    const pass = mode==='texture' ? bake : direct
    gl.useProgram(pass.program)
    gl.uniform1f(pass.phase,time*Math.PI/4)
    gl.uniform1f(pass.scale,scale)
    gl.uniform1i(pass.detail,detail)
    gl.uniformMatrix3fv(pass.matrix,false,[m.a,m.b,0,m.c,m.d,0,m.tx,m.ty,1])
    if (pass===bake) {
      if (!target) target = device.createTarget(cell,cell)
      else target.resize(cell,cell)
      target.bind()
      draw(bake,1,1)
      surface.bind()
      gl.bindTexture(gl.TEXTURE_2D,target.texture)
      gl.useProgram(sample.program)
      draw(sample,cols,rows)
      gl.bindTexture(gl.TEXTURE_2D,null)
    } else {
      surface.bind()
      draw(direct,cols,rows)
    }
  }
  return {render,dispose,surface}
}
