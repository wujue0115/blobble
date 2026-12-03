/**
 * Surface flow of the soup: a small "stable fluids" grid (Stam 1999).
 *
 * The chopstick stirs the water; the water then carries the oil. Because the
 * flow is kept divergence-free, a moving chopstick pushes water aside in front,
 * draws it in behind and leaves little eddies, like a real stir.
 *
 * Velocities are in bowl units per second. The grid covers [-1, 1]².
 */
export class WaterGrid {
  readonly n: number
  readonly cell: number
  u: Float32Array
  v: Float32Array
  private u0: Float32Array
  private v0: Float32Array
  private p: Float32Array
  private div: Float32Array
  /** 1 for cells inside the bowl, 0 for the bowl wall. */
  readonly fluid: Uint8Array

  constructor(n = 48) {
    this.n = n
    this.cell = 2 / n
    const size = (n + 2) * (n + 2)
    this.u = new Float32Array(size)
    this.v = new Float32Array(size)
    this.u0 = new Float32Array(size)
    this.v0 = new Float32Array(size)
    this.p = new Float32Array(size)
    this.div = new Float32Array(size)
    this.fluid = new Uint8Array(size)
    for (let j = 1; j <= n; j++) {
      for (let i = 1; i <= n; i++) {
        const [x, y] = this.cellCenter(i, j)
        this.fluid[this.idx(i, j)] = Math.hypot(x, y) < 1 ? 1 : 0
      }
    }
  }

  idx(i: number, j: number) {
    return i + (this.n + 2) * j
  }

  cellCenter(i: number, j: number): [number, number] {
    return [-1 + (i - 0.5) * this.cell, -1 + (j - 0.5) * this.cell]
  }

  /** Bilinear sample of the velocity field at a point in bowl units. */
  sample(x: number, y: number, out: { x: number; y: number }) {
    const fx = (x + 1) / this.cell + 0.5
    const fy = (y + 1) / this.cell + 0.5
    const i0 = Math.max(0, Math.min(this.n, Math.floor(fx)))
    const j0 = Math.max(0, Math.min(this.n, Math.floor(fy)))
    const tx = Math.max(0, Math.min(1, fx - i0))
    const ty = Math.max(0, Math.min(1, fy - j0))
    const a = this.idx(i0, j0)
    const b = a + 1
    const c = a + this.n + 2
    const d = c + 1
    const u = this.u
    const v = this.v
    out.x = (u[a]! * (1 - tx) + u[b]! * tx) * (1 - ty) + (u[c]! * (1 - tx) + u[d]! * tx) * ty
    out.y = (v[a]! * (1 - tx) + v[b]! * tx) * (1 - ty) + (v[c]! * (1 - tx) + v[d]! * tx) * ty
  }

  /**
   * Drags the water around a moving chopstick towards the chopstick's velocity.
   * `radius` is the width of the disturbed region.
   */
  stir(x: number, y: number, vx: number, vy: number, radius: number, strength: number) {
    const r2 = radius * radius
    const reach = Math.ceil((radius * 2) / this.cell)
    const ci = Math.round((x + 1) / this.cell + 0.5)
    const cj = Math.round((y + 1) / this.cell + 0.5)
    for (let j = Math.max(1, cj - reach); j <= Math.min(this.n, cj + reach); j++) {
      for (let i = Math.max(1, ci - reach); i <= Math.min(this.n, ci + reach); i++) {
        const k = this.idx(i, j)
        if (!this.fluid[k]) continue
        const [cx, cy] = this.cellCenter(i, j)
        const d2 = (cx - x) ** 2 + (cy - y) ** 2
        const w = Math.exp(-d2 / r2) * strength
        if (w < 1e-3) continue
        this.u[k]! += (vx - this.u[k]!) * Math.min(1, w)
        this.v[k]! += (vy - this.v[k]!) * Math.min(1, w)
      }
    }
  }

  step(dt: number, damping: number, swirl: number) {
    const { n, u, v } = this
    // Slow convection so the soup never looks frozen.
    if (swirl) {
      for (let j = 1; j <= n; j++) {
        for (let i = 1; i <= n; i++) {
          const k = this.idx(i, j)
          if (!this.fluid[k]) continue
          const [x, y] = this.cellCenter(i, j)
          u[k]! += -y * swirl * dt
          v[k]! += x * swirl * dt
        }
      }
    }
    this.u0.set(u)
    this.v0.set(v)
    this.advect(u, this.u0, dt)
    this.advect(v, this.v0, dt)
    this.project()

    const damp = Math.exp(-damping * dt)
    for (let k = 0; k < u.length; k++) {
      u[k]! *= damp
      v[k]! *= damp
    }
  }

  private advect(dst: Float32Array, src: Float32Array, dt: number) {
    const { n } = this
    const dt0 = dt / this.cell
    for (let j = 1; j <= n; j++) {
      for (let i = 1; i <= n; i++) {
        const k = this.idx(i, j)
        if (!this.fluid[k]) {
          dst[k] = 0
          continue
        }
        const x = Math.max(0.5, Math.min(n + 0.5, i - dt0 * this.u0[k]!))
        const y = Math.max(0.5, Math.min(n + 0.5, j - dt0 * this.v0[k]!))
        const i0 = Math.floor(x)
        const j0 = Math.floor(y)
        const s1 = x - i0
        const t1 = y - j0
        const a = this.idx(i0, j0)
        const c = a + n + 2
        dst[k] =
          (1 - s1) * ((1 - t1) * src[a]! + t1 * src[c]!) +
          s1 * ((1 - t1) * src[a + 1]! + t1 * src[c + 1]!)
      }
    }
  }

  /** Removes divergence so the water flows around instead of piling up. */
  private project() {
    const { n, u, v, p, div, fluid } = this
    const h = this.cell
    const stride = n + 2
    for (let k = 0; k < u.length; k++) {
      if (!fluid[k]) {
        u[k] = 0
        v[k] = 0
      }
    }
    for (let j = 1; j <= n; j++) {
      for (let i = 1; i <= n; i++) {
        const k = this.idx(i, j)
        div[k] = fluid[k] ? -0.5 * h * (u[k + 1]! - u[k - 1]! + v[k + stride]! - v[k - stride]!) : 0
        p[k] = 0
      }
    }
    for (let iter = 0; iter < 24; iter++) {
      for (let j = 1; j <= n; j++) {
        for (let i = 1; i <= n; i++) {
          const k = this.idx(i, j)
          if (!fluid[k]) continue
          const pc = p[k]!
          // Walls reflect pressure (no flow through the bowl).
          const l = fluid[k - 1] ? p[k - 1]! : pc
          const r = fluid[k + 1] ? p[k + 1]! : pc
          const b = fluid[k - stride] ? p[k - stride]! : pc
          const t = fluid[k + stride] ? p[k + stride]! : pc
          p[k] = (div[k]! + l + r + b + t) / 4
        }
      }
    }
    for (let j = 1; j <= n; j++) {
      for (let i = 1; i <= n; i++) {
        const k = this.idx(i, j)
        if (!fluid[k]) continue
        const pc = p[k]!
        const l = fluid[k - 1] ? p[k - 1]! : pc
        const r = fluid[k + 1] ? p[k + 1]! : pc
        const b = fluid[k - stride] ? p[k - stride]! : pc
        const t = fluid[k + stride] ? p[k + stride]! : pc
        u[k]! -= (0.5 * (r - l)) / h
        v[k]! -= (0.5 * (t - b)) / h
      }
    }
  }
}
