/**
 * Oil droplets as a particle fluid with surface tension.
 *
 * Each droplet is a cluster of particles held together by Clavet et al.'s
 * "double density relaxation" (Particle-based Viscoelastic Fluid Simulation,
 * 2005). Particles that drift too far apart pull back together (surface
 * tension), crowded ones push apart (incompressibility). Stretching, necking,
 * merging, splitting and the wobble after a merge all emerge from that, rather
 * than being scripted.
 *
 * Units: bowl units (soup radius 1). Velocities inside the solver are in units
 * per step; the public Tip uses units per second.
 */
import type { WaterGrid } from './water'

export const STEP = 1 / 120

export const OIL = {
  /** Rest spacing between particles. */
  spacing: 0.02,
  /** Interaction radius (≈ 2.5 × spacing). */
  h: 0.05,
  /** Pressure stiffness; negative pressure at the surface is the surface tension. */
  stiffness: 0.045,
  /** Near-pressure stiffness: stops particles from clumping. */
  nearStiffness: 0.08,
  /** Rest density relative to a relaxed hexagonal packing. Above 1 tightens the surface. */
  restDensity: 1.5,
  /** Density relaxation passes per step; more passes = firmer, more cohesive oil. */
  relaxIterations: 3,
  /** Oil is thicker than water: damps relative motion inside a droplet. */
  viscosity: 0.25,
  /** Fraction per step that oil velocity follows the water surface flow. */
  waterCoupling: 0.03,
  /** Chopstick tip radius. */
  tipRadius: 0.017,
  /** Oil touching within this distance of the chopstick surface wets it. */
  adhesionRange: 0.02,
  /**
   * Wetted oil keeps clinging until it is stretched this far from the
   * chopstick surface (contact-line hysteresis), so a slow stroke drags the
   * whole droplet and a fast one tears it off.
   */
  breakRange: 0.045,
  /**
   * Oil can only wet a chopstick moving slower than this (units/s); between
   * slipSlow and slipFast adhesion fades out, so a quick swipe slides through
   * the oil instead of carrying it.
   */
  slipSlow: 0.7,
  slipFast: 1.7,
  /** Cap on how far adhesion moves a particle per step (× h): above it the oil slips. */
  maxPull: 0.32,
  /** How firmly wetted oil follows the chopstick, per step. */
  adhesion: 0.17,
  /** Particles closer than this (× h) count as the same droplet. */
  connect: 0.72,
  /** Velocity cap per step (× h), keeps the solver stable on wild strokes. */
  maxSpeed: 0.5,
}

export interface Tip {
  x: number
  y: number
  /** Units per second. */
  vx: number
  vy: number
  /** True while the chopstick is dipped into the soup. */
  down: boolean
}

export type SoupEvent =
  | { type: 'merge'; x: number; y: number; r: number }
  | { type: 'split'; x: number; y: number; r: number }

/** Area a single particle stands for, so droplet radius ≈ sqrt(count · this / π). */
export const PARTICLE_AREA = OIL.spacing * OIL.spacing * (Math.sqrt(3) / 2)

const kernelSum = (() => {
  // Density an interior particle sees in a relaxed hexagonal packing.
  const { spacing: s, h } = OIL
  let rho = 0
  const reach = Math.ceil(h / s) + 1
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      if (i === 0 && j === 0) continue
      const x = (i + (j & 1) * 0.5) * s
      const y = j * s * (Math.sqrt(3) / 2)
      const q = Math.hypot(x, y) / h
      if (q < 1) rho += (1 - q) ** 2
    }
  }
  return rho
})()

export class OilSim {
  readonly count: number
  x: Float64Array
  y: Float64Array
  vx: Float64Array
  vy: Float64Array
  private px: Float64Array
  private py: Float64Array
  /** Droplet label per particle, refreshed by label(). */
  labels: Int32Array
  /** 1 while the particle is wetting the chopstick. */
  attached: Uint8Array

  // Uniform grid for neighbour search.
  private gridN: number
  private cellStart: Int32Array
  private cellItems: Int32Array
  private cellOf: Int32Array
  private cellFill: Int32Array
  // Neighbour lists in CSR form.
  private nbStart: Int32Array
  private nbList: Int32Array

  private readonly rho0 = kernelSum * OIL.restDensity
  /** Radius the current neighbour lists were built with (0 = stale). */
  private nbRadius = 0
  private flow = { x: 0, y: 0 }

  constructor(points: ArrayLike<number>) {
    this.count = points.length / 2
    const n = this.count
    this.x = new Float64Array(n)
    this.y = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      this.x[i] = points[i * 2]!
      this.y[i] = points[i * 2 + 1]!
    }
    this.vx = new Float64Array(n)
    this.vy = new Float64Array(n)
    this.px = new Float64Array(n)
    this.py = new Float64Array(n)
    this.labels = new Int32Array(n)
    this.attached = new Uint8Array(n)

    this.gridN = Math.ceil(2.2 / OIL.h)
    this.cellStart = new Int32Array(this.gridN * this.gridN + 1)
    this.cellItems = new Int32Array(n)
    this.cellOf = new Int32Array(n)
    this.cellFill = new Int32Array(this.gridN * this.gridN)
    this.nbStart = new Int32Array(n + 1)
    this.nbList = new Int32Array(Math.max(1, n * 32))
  }

  private cellIndex(x: number, y: number) {
    const g = this.gridN
    const cx = Math.max(0, Math.min(g - 1, Math.floor((x + 1.1) / OIL.h)))
    const cy = Math.max(0, Math.min(g - 1, Math.floor((y + 1.1) / OIL.h)))
    return cx + cy * g
  }

  /** Bins particles into the grid and builds each particle's neighbour list. */
  private findNeighbours(radius: number) {
    const { count: n, x, y, gridN: g, cellStart, cellItems, cellOf } = this
    cellStart.fill(0)
    for (let i = 0; i < n; i++) {
      const c = this.cellIndex(x[i]!, y[i]!)
      cellOf[i] = c
      cellStart[c + 1]!++
    }
    for (let c = 0; c < g * g; c++) cellStart[c + 1]! += cellStart[c]!
    const fill = this.cellFill
    fill.set(cellStart.subarray(0, g * g))
    for (let i = 0; i < n; i++) cellItems[fill[cellOf[i]!]!++] = i

    const r2 = radius * radius
    let m = 0
    for (let i = 0; i < n; i++) {
      this.nbStart[i] = m
      const c = cellOf[i]!
      const cx = c % g
      const cy = (c - cx) / g
      const xi = x[i]!
      const yi = y[i]!
      for (let oy = -1; oy <= 1; oy++) {
        const yy = cy + oy
        if (yy < 0 || yy >= g) continue
        for (let ox = -1; ox <= 1; ox++) {
          const xx = cx + ox
          if (xx < 0 || xx >= g) continue
          const cc = xx + yy * g
          for (let k = cellStart[cc]!; k < cellStart[cc + 1]!; k++) {
            const j = cellItems[k]!
            if (j === i) continue
            const dx = x[j]! - xi
            const dy = y[j]! - yi
            if (dx * dx + dy * dy >= r2) continue
            if (m >= this.nbList.length) this.growNeighbourList()
            this.nbList[m++] = j
          }
        }
      }
    }
    this.nbStart[n] = m
    this.nbRadius = radius
  }

  private growNeighbourList() {
    const bigger = new Int32Array(this.nbList.length * 2)
    bigger.set(this.nbList)
    this.nbList = bigger
  }

  step(tip: Tip | null, water: WaterGrid | null) {
    const { count: n, x, y, vx, vy, px, py } = this
    const { h } = OIL

    // 1. The water surface carries the oil.
    if (water) {
      const c = OIL.waterCoupling
      for (let i = 0; i < n; i++) {
        water.sample(x[i]!, y[i]!, this.flow)
        vx[i]! += (this.flow.x * STEP - vx[i]!) * c
        vy[i]! += (this.flow.y * STEP - vy[i]!) * c
      }
    }

    // 2. Viscosity: neighbours moving towards each other share momentum.
    // The lists from the end of the previous step are still close enough.
    if (this.nbRadius !== h) this.findNeighbours(h)
    this.applyViscosity()

    // 3. Predict positions.
    const cap = OIL.maxSpeed * h
    for (let i = 0; i < n; i++) {
      const s = Math.sqrt(vx[i]! * vx[i]! + vy[i]! * vy[i]!)
      if (s > cap) {
        vx[i]! *= cap / s
        vy[i]! *= cap / s
      }
      px[i] = x[i]!
      py[i] = y[i]!
      x[i]! += vx[i]!
      y[i]! += vy[i]!
    }

    // 4. Surface tension and incompressibility.
    this.findNeighbours(h)
    for (let it = 0; it < OIL.relaxIterations; it++) this.relaxDensity()

    // 5. Chopstick and bowl wall.
    if (tip?.down) this.applyChopstick(tip)
    else this.attached.fill(0)
    this.applyWall()

    // 6. Velocity from the corrected positions.
    for (let i = 0; i < n; i++) {
      vx[i] = x[i]! - px[i]!
      vy[i] = y[i]! - py[i]!
    }
  }

  private applyViscosity() {
    const { count: n, x, y, vx, vy, nbStart, nbList } = this
    const { h, viscosity } = OIL
    for (let i = 0; i < n; i++) {
      for (let k = nbStart[i]!; k < nbStart[i + 1]!; k++) {
        const j = nbList[k]!
        if (j < i) continue
        const dx = x[j]! - x[i]!
        const dy = y[j]! - y[i]!
        const r = Math.sqrt(dx * dx + dy * dy)
        if (r < 1e-9) continue
        const q = r / h
        const ux = dx / r
        const uy = dy / r
        const inward = (vx[i]! - vx[j]!) * ux + (vy[i]! - vy[j]!) * uy
        if (inward <= 0) continue
        const imp = 0.5 * (1 - q) * viscosity * inward
        vx[i]! -= imp * ux
        vy[i]! -= imp * uy
        vx[j]! += imp * ux
        vy[j]! += imp * uy
      }
    }
  }

  private relaxDensity() {
    const { count: n, x, y, nbStart, nbList, rho0 } = this
    const { h, stiffness, nearStiffness } = OIL
    for (let i = 0; i < n; i++) {
      const a0 = nbStart[i]!
      const a1 = nbStart[i + 1]!
      let rho = 0
      let rhoNear = 0
      for (let k = a0; k < a1; k++) {
        const j = nbList[k]!
        const ddx = x[j]! - x[i]!
        const ddy = y[j]! - y[i]!
        const q = Math.sqrt(ddx * ddx + ddy * ddy) / h
        if (q >= 1) continue
        const a = 1 - q
        rho += a * a
        rhoNear += a * a * a
      }
      const pressure = stiffness * (rho - rho0)
      const nearPressure = nearStiffness * rhoNear

      let dxi = 0
      let dyi = 0
      for (let k = a0; k < a1; k++) {
        const j = nbList[k]!
        const dx = x[j]! - x[i]!
        const dy = y[j]! - y[i]!
        const r = Math.sqrt(dx * dx + dy * dy)
        if (r >= h || r < 1e-9) continue
        const a = 1 - r / h
        const d = 0.5 * h * (pressure * a + nearPressure * a * a)
        const ux = (dx / r) * d
        const uy = (dy / r) * d
        x[j]! += ux
        y[j]! += uy
        dxi -= ux
        dyi -= uy
      }
      x[i]! += dxi
      y[i]! += dyi
    }
  }

  private applyChopstick(tip: Tip) {
    const { count: n, x, y, attached } = this
    const { tipRadius, adhesionRange, breakRange, adhesion, spacing, h } = OIL
    // Wetted oil settles in a film hugging the chopstick.
    const film = tipRadius + spacing * 0.6
    const maxPull = OIL.maxPull * h
    const speed = Math.hypot(tip.vx, tip.vy)
    const wet = 1 - Math.min(1, Math.max(0, (speed - OIL.slipSlow) / (OIL.slipFast - OIL.slipSlow)))
    for (let i = 0; i < n; i++) {
      const dx = x[i]! - tip.x
      const dy = y[i]! - tip.y
      const d = Math.sqrt(dx * dx + dy * dy)
      const gap = d - tipRadius

      if (attached[i]) {
        if (gap > breakRange * wet) attached[i] = 0
      } else if (gap < adhesionRange && wet > 0) {
        attached[i] = 1
      }
      if (!attached[i] && d >= tipRadius) continue

      const ux = d > 1e-9 ? dx / d : 1
      const uy = d > 1e-9 ? dy / d : 0
      if (d < tipRadius) {
        // Oil can't be inside the wood.
        x[i] = tip.x + ux * tipRadius
        y[i] = tip.y + uy * tipRadius
        continue
      }
      // A stretched contact pulls harder, up to the point where it lets go.
      const pull = Math.max(-maxPull, Math.min(maxPull, (film - d) * adhesion * wet))
      x[i]! += ux * pull
      y[i]! += uy * pull
    }
  }

  private applyWall() {
    const { count: n, x, y } = this
    const limit = 1 - OIL.spacing * 0.5
    for (let i = 0; i < n; i++) {
      const d2 = x[i]! * x[i]! + y[i]! * y[i]!
      if (d2 <= limit * limit) continue
      const d = Math.sqrt(d2)
      x[i] = (x[i]! / d) * limit
      y[i] = (y[i]! / d) * limit
    }
  }

  /**
   * Labels connected droplets (union-find over close neighbours).
   * Returns the number of droplets.
   */
  label(): number {
    const n = this.count
    const parent = new Int32Array(n)
    for (let i = 0; i < n; i++) parent[i] = i
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]!]!
        i = parent[i]!
      }
      return i
    }
    const r = OIL.connect * OIL.h
    this.findNeighbours(r)
    for (let i = 0; i < n; i++) {
      for (let k = this.nbStart[i]!; k < this.nbStart[i + 1]!; k++) {
        const j = this.nbList[k]!
        if (j < i) continue
        const a = find(i)
        const b = find(j)
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b)
      }
    }
    let droplets = 0
    for (let i = 0; i < n; i++) {
      const root = find(i)
      this.labels[i] = root
      if (root === i) droplets++
    }
    return droplets
  }
}
