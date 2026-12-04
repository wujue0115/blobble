import { MAX_RIPPLES, fullscreenVertex, sceneFragment, splatFragment, splatVertex } from './shaders'
import { OIL } from './oil'

export interface TipView {
  x: number
  y: number
  /** 0 = hovering above the soup, 1 = dipped in. */
  down: number
  visible: boolean
}

/** Bowl rim outer radius in bowl units; the layout keeps it on screen. */
export const BOWL_EXTENT = 1.16
/** Oil field is rendered at this fraction of the canvas resolution. */
const FIELD_SCALE = 0.5
/** Radius of each particle's splat, in bowl units. */
const SPLAT_RADIUS = OIL.spacing * 1.9
/** Field value at the oil edge. */
const THRESHOLD = 1.0

type Uniforms<K extends string> = Record<K, WebGLUniformLocation | null>

function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const make = (type: number, src: string) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed')
    }
    return shader
  }
  const program = gl.createProgram()
  gl.attachShader(program, make(gl.VERTEX_SHADER, vs))
  gl.attachShader(program, make(gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'program link failed')
  }
  return program
}

function locate<K extends string>(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  names: readonly K[],
) {
  const out = {} as Uniforms<K>
  for (const name of names) out[name] = gl.getUniformLocation(program, name)
  return out
}

const SPLAT_UNIFORMS = ['uCenter', 'uScale', 'uCanvas', 'uPointSize', 'uGain'] as const
const SCENE_UNIFORMS = [
  'uCenter',
  'uScale',
  'uCanvas',
  'uTime',
  'uField',
  'uFieldTexel',
  'uFieldUnits',
  'uFieldGain',
  'uThreshold',
  'uSeam',
  'uRipples',
  'uTip',
  'uDark',
] as const

export class SoupRenderer {
  private gl: WebGL2RenderingContext
  private splat: WebGLProgram
  private scene: WebGLProgram
  private splatU: Uniforms<(typeof SPLAT_UNIFORMS)[number]>
  private sceneU: Uniforms<(typeof SCENE_UNIFORMS)[number]>
  private splatVao: WebGLVertexArrayObject
  private sceneVao: WebGLVertexArrayObject
  private pointBuffer: WebGLBuffer
  private pointData = new Float32Array(0)
  private filmBuffer: WebGLBuffer
  private filmData = new Float32Array(0)
  /** 8-bit fallback targets can't hold the signed seam channel. */
  private seams: boolean

  private fieldTex: WebGLTexture
  private fieldFbo: WebGLFramebuffer
  private fieldW = 0
  private fieldH = 0
  /** Float targets keep full precision; 8-bit falls back to a scaled range. */
  private fieldGain: number
  private fieldFormat: { internal: number; format: number; type: number }
  private maxPointSize: number

  private rippleData = new Float32Array(MAX_RIPPLES * 4)
  private rippleCursor = 0

  /** Device pixels per bowl unit, updated by resize(). */
  scale = 1
  /** 0 for the light theme, 1 for the dark one. */
  dark = 0
  /** Bowl centre in device pixels; y counts up from the bottom, like gl_FragCoord. */
  centerX = 0
  centerY = 0

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false })
    if (!gl) throw new Error('WebGL2 is not supported in this browser')
    this.gl = gl

    const floatTargets =
      !!gl.getExtension('EXT_color_buffer_float') ||
      !!gl.getExtension('EXT_color_buffer_half_float')
    this.fieldFormat = floatTargets
      ? { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT }
      : { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE }
    this.fieldGain = floatTargets ? 1 : 8
    this.seams = floatTargets
    const pointRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array
    this.maxPointSize = pointRange[1] ?? 64

    this.splat = compile(gl, splatVertex, splatFragment)
    this.scene = compile(gl, fullscreenVertex, sceneFragment)
    this.splatU = locate(gl, this.splat, SPLAT_UNIFORMS)
    this.sceneU = locate(gl, this.scene, SCENE_UNIFORMS)

    // Full-screen triangle for the scene pass.
    this.sceneVao = gl.createVertexArray()
    gl.bindVertexArray(this.sceneVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const sceneLoc = gl.getAttribLocation(this.scene, 'aPos')
    gl.enableVertexAttribArray(sceneLoc)
    gl.vertexAttribPointer(sceneLoc, 2, gl.FLOAT, false, 0, 0)

    // One point per oil particle for the splat pass.
    this.splatVao = gl.createVertexArray()
    gl.bindVertexArray(this.splatVao)
    this.pointBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer)
    const splatLoc = gl.getAttribLocation(this.splat, 'aPos')
    gl.enableVertexAttribArray(splatLoc)
    gl.vertexAttribPointer(splatLoc, 2, gl.FLOAT, false, 0, 0)
    this.filmBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.filmBuffer)
    const filmLoc = gl.getAttribLocation(this.splat, 'aFilm')
    gl.enableVertexAttribArray(filmLoc)
    gl.vertexAttribPointer(filmLoc, 1, gl.FLOAT, false, 0, 0)
    gl.bindVertexArray(null)

    this.fieldTex = gl.createTexture()
    this.fieldFbo = gl.createFramebuffer()
    this.allocateField(1, 1)
  }

  private allocateField(w: number, h: number) {
    const gl = this.gl
    const { internal, format, type } = this.fieldFormat
    this.fieldW = w
    this.fieldH = h
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fieldFbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fieldTex, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  /**
   * Resizes the drawing buffers to the canvas' CSS size and fits the bowl in
   * the band left between `insets.top` and `insets.bottom` (CSS pixels), so
   * page text above and below never overlaps it.
   */
  resize(cssWidth: number, cssHeight: number, dpr: number, insets = { top: 0, bottom: 0 }) {
    const ratio = Math.min(dpr, 2)
    const w = Math.max(1, Math.round(cssWidth * ratio))
    const h = Math.max(1, Math.round(cssHeight * ratio))
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
    const top = insets.top * ratio
    const bottom = insets.bottom * ratio
    const gap = 12 * ratio
    const band = Math.max(1, h - top - bottom)
    // About 92% of the width on phones, at most 72% of the height on wide
    // screens, and always clear of the text above and below.
    const radius = Math.max(1, Math.min(w * 0.46, h * 0.36, band / 2 - gap))
    this.scale = radius / BOWL_EXTENT
    this.centerX = w / 2
    this.centerY = bottom + band / 2
    const fw = Math.max(1, Math.round(w * FIELD_SCALE))
    const fh = Math.max(1, Math.round(h * FIELD_SCALE))
    if (fw !== this.fieldW || fh !== this.fieldH) this.allocateField(fw, fh)
  }

  /** Converts a point in CSS pixels (relative to the canvas) to bowl units. */
  toBowl(cssX: number, cssY: number) {
    const ratio = this.canvas.width / Math.max(1, this.canvas.clientWidth)
    return {
      x: (cssX * ratio - this.centerX) / this.scale,
      y: (this.canvas.height - cssY * ratio - this.centerY) / this.scale,
    }
  }

  addRipple(x: number, y: number, time: number, strength: number) {
    this.rippleData.set([x, y, time, strength], this.rippleCursor * 4)
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES
  }

  clearRipples() {
    this.rippleData.fill(0)
  }

  render(
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    film: ArrayLike<number>,
    count: number,
    tip: TipView,
    time: number,
  ) {
    const gl = this.gl
    const canvasW = this.canvas.width
    const canvasH = this.canvas.height

    // Pass 1: splat every oil particle into the density field.
    gl.bindVertexArray(this.splatVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer)
    if (this.pointData.length < count * 2) {
      this.pointData = new Float32Array(count * 2)
      gl.bufferData(gl.ARRAY_BUFFER, this.pointData.byteLength, gl.DYNAMIC_DRAW)
    }
    for (let i = 0; i < count; i++) {
      this.pointData[i * 2] = xs[i]!
      this.pointData[i * 2 + 1] = ys[i]!
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pointData, 0, count * 2)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.filmBuffer)
    if (this.filmData.length < count) {
      this.filmData = new Float32Array(count)
      gl.bufferData(gl.ARRAY_BUFFER, this.filmData.byteLength, gl.DYNAMIC_DRAW)
    }
    for (let i = 0; i < count; i++) this.filmData[i] = this.seams ? film[i]! : 0
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.filmData, 0, count)

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fieldFbo)
    gl.viewport(0, 0, this.fieldW, this.fieldH)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.useProgram(this.splat)
    const u = this.splatU
    gl.uniform2f(u.uCenter, this.centerX, this.centerY)
    gl.uniform1f(u.uScale, this.scale)
    gl.uniform2f(u.uCanvas, canvasW, canvasH)
    const pointSize = 2 * SPLAT_RADIUS * this.scale * FIELD_SCALE
    gl.uniform1f(u.uPointSize, Math.min(this.maxPointSize, pointSize))
    gl.uniform1f(u.uGain, 1 / this.fieldGain)
    gl.drawArrays(gl.POINTS, 0, count)
    gl.disable(gl.BLEND)

    // Pass 2: the scene, reading the field.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvasW, canvasH)
    gl.useProgram(this.scene)
    gl.bindVertexArray(this.sceneVao)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex)
    const s = this.sceneU
    gl.uniform2f(s.uCenter, this.centerX, this.centerY)
    gl.uniform1f(s.uScale, this.scale)
    gl.uniform2f(s.uCanvas, canvasW, canvasH)
    gl.uniform1f(s.uTime, time)
    gl.uniform1i(s.uField, 0)
    gl.uniform2f(s.uFieldTexel, 1 / this.fieldW, 1 / this.fieldH)
    gl.uniform1f(s.uFieldUnits, canvasW / this.fieldW / this.scale)
    gl.uniform1f(s.uFieldGain, this.fieldGain)
    gl.uniform1f(s.uThreshold, THRESHOLD)
    gl.uniform1f(s.uSeam, this.seams ? 1 : 0)
    gl.uniform4fv(s.uRipples, this.rippleData)
    gl.uniform4f(s.uTip, tip.x, tip.y, tip.down, tip.visible ? 1 : 0)
    gl.uniform1f(s.uDark, this.dark)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindVertexArray(null)
  }

  /**
   * Copies the bowl into a square 2D canvas. Call it straight after render():
   * the WebGL drawing buffer is only guaranteed until the frame is presented.
   */
  captureBowl(size = 960) {
    // Wide enough to include the soft shadow around the bowl.
    const side = 2 * BOWL_EXTENT * this.scale * 1.2
    const out = document.createElement('canvas')
    out.width = out.height = size
    out
      .getContext('2d')
      ?.drawImage(
        this.canvas,
        this.centerX - side / 2,
        this.canvas.height - this.centerY - side / 2,
        side,
        side,
        0,
        0,
        size,
        size,
      )
    return out
  }

  dispose() {
    const gl = this.gl
    gl.deleteProgram(this.splat)
    gl.deleteProgram(this.scene)
    gl.deleteTexture(this.fieldTex)
    gl.deleteFramebuffer(this.fieldFbo)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
