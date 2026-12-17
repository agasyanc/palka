import type { SurfaceMetrics } from './surface.js'
export type { SurfaceMetrics } from './surface.js'

export interface WebGLDeviceOptions {
  onLost?(): void
  /** Build new programs, locations and targets, then redraw from the document. */
  onRestored?(): void
}

function required<T>(value: T | null): T {
  if (!value) throw new Error('WebGL resource allocation failed')
  return value
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = required(gl.createProgram())
  function attach(type: number, source: string) {
    const shader = required(gl.createShader(type))
    try {
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) || 'WebGL shader compilation failed')
      gl.attachShader(program, shader)
    } finally {
      gl.deleteShader(shader)
    }
  }
  try {
    attach(gl.VERTEX_SHADER, vertex)
    attach(gl.FRAGMENT_SHADER, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) || 'WebGL program link failed')
    return program
  } catch (error) {
    gl.deleteProgram(program)
    throw error
  }
}

/** Owns resources created through this device. The host retains the WebGL context. */
export class WebGLDevice {
  private readonly programs = new Map<string, WebGLProgram>()
  private readonly targets = new Set<WebGLRenderTarget>()
  private readonly buffers = new Set<WebGLBuffer>()
  private readonly textures = new Set<WebGLTexture>()
  private closed = false
  private lost = false

  constructor(readonly gl: WebGL2RenderingContext, private readonly options: WebGLDeviceOptions = {}) {
    this.lost = gl.isContextLost()
    gl.canvas.addEventListener('webglcontextlost', this.lose)
    gl.canvas.addEventListener('webglcontextrestored', this.restore)
  }

  get available(): boolean { return !this.closed && !this.lost && !this.gl.isContextLost() }

  private check(): void {
    if (!this.available) throw new Error('WebGL device unavailable')
  }

  /** Programs are shared by source within one context generation. */
  createProgram({vertex, fragment}: { vertex: string, fragment: string }): WebGLProgram {
    this.check()
    const key = vertex.length + ':' + vertex + fragment
    let program = this.programs.get(key)
    if (!program) {
      program = link(this.gl, vertex, fragment)
      this.programs.set(key, program)
    }
    return program
  }

  createBuffer(): WebGLBuffer {
    this.check()
    const buffer = required(this.gl.createBuffer())
    this.buffers.add(buffer)
    return buffer
  }

  deleteBuffer(buffer: WebGLBuffer): void {
    if (this.buffers.delete(buffer)) this.gl.deleteBuffer(buffer)
  }

  createTexture(): WebGLTexture {
    this.check()
    const texture = required(this.gl.createTexture())
    this.textures.add(texture)
    return texture
  }

  deleteTexture(texture: WebGLTexture): void {
    if (this.textures.delete(texture)) this.gl.deleteTexture(texture)
  }

  createTarget(width: number, height: number): WebGLRenderTarget {
    this.check()
    const target = new WebGLRenderTarget(this.gl, width, height, () => this.targets.delete(target))
    this.targets.add(target)
    return target
  }

  private readonly lose = (event: Event) => {
    event.preventDefault()
    this.lost = true
    this.release()
    this.options.onLost?.()
  }

  private readonly restore = () => {
    this.lost = false
    this.options.onRestored?.()
  }

  private release(): void {
    for (const target of this.targets) target.dispose()
    if (!this.lost) {
      const current = this.programs.size && this.gl.getParameter(this.gl.CURRENT_PROGRAM)
      for (const program of this.programs.values()) {
        if (program === current) this.gl.useProgram(null)
        this.gl.deleteProgram(program)
      }
      for (const buffer of this.buffers) this.gl.deleteBuffer(buffer)
      for (const texture of this.textures) this.gl.deleteTexture(texture)
    }
    this.programs.clear()
    this.buffers.clear()
    this.textures.clear()
  }

  dispose(): void {
    if (this.closed) return
    this.closed = true
    this.gl.canvas.removeEventListener('webglcontextlost', this.lose)
    this.gl.canvas.removeEventListener('webglcontextrestored', this.restore)
    this.release()
  }
}

/** Default framebuffer. Layout is supplied by the host in logical and physical units. */
export class WebGLSurface {
  private size: Readonly<SurfaceMetrics>

  constructor(readonly device: WebGLDevice) {
    const { width, height } = device.gl.canvas
    this.size = Object.freeze({width,height,pixelWidth:width,pixelHeight:height,pixelRatioX:1,pixelRatioY:1})
  }

  get metrics(): Readonly<SurfaceMetrics> { return this.size }

  resize(size: SurfaceMetrics, { css = true } = {}): void {
    const { canvas } = this.device.gl
    if (canvas.width !== size.pixelWidth) canvas.width = size.pixelWidth
    if (canvas.height !== size.pixelHeight) canvas.height = size.pixelHeight
    if (css && 'style' in canvas) {
      canvas.style.width = size.width + 'px'
      canvas.style.height = size.height + 'px'
    }
    this.size = Object.freeze({...size})
  }

  /** Binds the screen without clearing it or changing blend and clip state. */
  bind(): void {
    if (!this.device.available) throw new Error('WebGL device unavailable')
    const { gl } = this.device
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
  }
}

/** Single-sample RGBA8 color attachment in physical pixels. */
export class WebGLRenderTarget {
  private attachment?: { texture: WebGLTexture, framebuffer: WebGLFramebuffer, width: number, height: number }

  constructor(private readonly gl: WebGL2RenderingContext, width: number, height: number,
              private readonly onDispose?: () => void) {
    this.attachment = this.allocate(width, height)
  }

  private get current() {
    if (!this.attachment) throw new Error('Disposed WebGL target')
    return this.attachment
  }

  get texture(): WebGLTexture { return this.current.texture }
  get width(): number { return this.current.width }
  get height(): number { return this.current.height }
  get byteLength(): number { return this.width * this.height * 4 }

  private allocate(width: number, height: number) {
    const gl = this.gl
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE)
    if (![width,height].every(n => Number.isInteger(n) && n > 0 && n <= limit))
      throw new RangeError('Invalid WebGL target size')
    const previousTexture = gl.getParameter(gl.TEXTURE_BINDING_2D)
    const previousDraw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
    const texture = required(gl.createTexture())
    const framebuffer = gl.createFramebuffer()
    try {
      if (!framebuffer) throw new Error('WebGL framebuffer allocation failed')
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      if (gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('Incomplete WebGL framebuffer')
      return { texture, framebuffer, width, height }
    } catch (error) {
      gl.deleteFramebuffer(framebuffer)
      gl.deleteTexture(texture)
      throw error
    } finally {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, previousDraw)
      gl.bindTexture(gl.TEXTURE_2D, previousTexture)
    }
  }

  resize(width: number, height: number): void {
    const old = this.current
    if (old.width === width && old.height === height) return
    this.attachment = this.allocate(width, height)
    this.gl.deleteFramebuffer(old.framebuffer)
    this.gl.deleteTexture(old.texture)
  }

  bind(): void {
    const { framebuffer, width, height } = this.current
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, framebuffer)
    this.gl.viewport(0, 0, width, height)
  }

  dispose(): void {
    if (!this.attachment) return
    if (!this.gl.isContextLost()) {
      this.gl.deleteFramebuffer(this.attachment.framebuffer)
      this.gl.deleteTexture(this.attachment.texture)
    }
    this.attachment = undefined
    this.onDispose?.()
  }
}
