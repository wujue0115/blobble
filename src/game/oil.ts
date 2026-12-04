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
 * Two droplets that touch don't merge straight away: a thin film of soup is
 * trapped between them, and the proteins in the broth keep it from draining
 * (the Marangoni effect). Particles of different droplets only push apart and
 * cling weakly, so the pair sticks together along a flat seam until the film
 * breaks: when a chopstick pokes it, when they are squeezed hard, or after a
 * while (decided by Soup).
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
  /** How strongly two touching droplets cling to each other across the film. */
  filmCling: 0.05,
  /** Squeezed closer than this (× spacing), the film breaks. */
  filmBreak: 0.3,
  /** A chopstick this close to a seam (beyond its radius) breaks the film. */
  pokeRange: 0.03,
  /** A droplet that has just torn off doesn't cling to its parent for this long (s). */
  youngFor: 0.4,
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
  /**
   * Which droplet each particle belongs to. Particles of different bodies are
   * kept apart by a film; fuse() joins two bodies once their film breaks.
   */
  body: Int32Array
  /**
   * Per particle, for drawing the seam between stuck droplets: 0 away from any
   * seam, otherwise ±1 for the two sides of it. Refreshed by label().
   */
  film: Float32Array
  /** Body pairs touching through a film at the last label(), as `a * count + b` with a < b. */
  contacts = new Set<number>()
  /** 1 for particles of a body that has just torn off: it doesn't cling to others yet. */
  private young: Uint8Array
  /** When each body (by id) last changed shape by splitting or merging, in seconds. */
  private born: Float64Array
  private time = 0
  private labelled = false
  /** Body pairs whose film broke during this step. */
  private broken: number[] = []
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
    this.body = new Int32Array(n)
    this.film = new Float32Array(n)
    this.young = new Uint8Array(n)
    this.born = new Float64Array(n).fill(-1e9)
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
    this.time += STEP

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
    if (tip?.down) {
      this.applyChopstick(tip)
      this.pokeFilms(tip)
    } else this.attached.fill(0)
    this.applyWall()

    for (const key of this.broken) this.fuse(Math.floor(key / n), key % n)
    this.broken.length = 0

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
    const { count: n, x, y, nbStart, nbList, rho0, body, young } = this
    const { h, stiffness, nearStiffness, filmCling } = OIL
    const breakR = OIL.filmBreak * OIL.spacing
    for (let i = 0; i < n; i++) {
      const a0 = nbStart[i]!
      const a1 = nbStart[i + 1]!
      const bi = body[i]!
      let rho = 0
      let rhoNear = 0
      // Each droplet's surface tension sees only its own oil, so its surface stays
      // taut against a neighbour; any oil nearby still resists being crowded.
      for (let k = a0; k < a1; k++) {
        const j = nbList[k]!
        const ddx = x[j]! - x[i]!
        const ddy = y[j]! - y[i]!
        const q = Math.sqrt(ddx * ddx + ddy * ddy) / h
        if (q >= 1) continue
        const a = 1 - q
        if (body[j] === bi) rho += a * a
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
        let d: number
        if (body[j] === bi) {
          d = 0.5 * h * (pressure * a + nearPressure * a * a)
        } else {
          if (r < breakR) this.breakFilm(bi, body[j]!)
          const cling = young[i] || young[j] ? 0 : filmCling * a * (1 - a)
          d = 0.5 * h * (nearPressure * a * a - cling)
        }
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

  private breakFilm(a: number, b: number) {
    const n = this.count
    this.broken.push(a < b ? a * n + b : b * n + a)
  }

  /** A chopstick touching a seam breaks the film there. */
  private pokeFilms(tip: Tip) {
    const { count: n, x, y, film, body, nbStart, nbList } = this
    const reach = OIL.tipRadius + OIL.pokeRange
    for (let i = 0; i < n; i++) {
      if (film[i] === 0) continue
      const dx = x[i]! - tip.x
      const dy = y[i]! - tip.y
      if (dx * dx + dy * dy > reach * reach) continue
      for (let k = nbStart[i]!; k < nbStart[i + 1]!; k++) {
        const j = nbList[k]!
        if (body[j] !== body[i]) this.breakFilm(body[i]!, body[j]!)
      }
    }
  }

  /** True while body `id` has just torn off and doesn't cling to others yet. */
  isYoung(id: number) {
    return this.time - this.born[id]! < OIL.youngFor
  }

  /** Joins body b into body a: the film between them broke and the oil flows together. */
  fuse(a: number, b: number) {
    if (a === b) return
    const { count: n, body } = this
    for (let i = 0; i < n; i++) if (body[i] === b) body[i] = a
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
    const { body, film, young, born, contacts } = this
    const r = OIL.connect * OIL.h
    this.findNeighbours(r)
    film.fill(0)
    contacts.clear()
    for (let i = 0; i < n; i++) {
      for (let k = this.nbStart[i]!; k < this.nbStart[i + 1]!; k++) {
        const j = this.nbList[k]!
        if (body[j] !== body[i]) {
          // Touching through a film: separate droplets.
          film[i] = body[i]! < body[j]! ? 1 : -1
          if (j > i) contacts.add(Math.min(body[i]!, body[j]!) * n + Math.max(body[i]!, body[j]!))
          continue
        }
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
    // Each connected piece becomes its own body, so a piece that tears off
    // will meet its parent through a film. Contacts were keyed by the old ids.
    const remap = new Map<number, number>()
    for (let i = 0; i < n; i++) {
      const root = this.labels[i]!
      if (body[i] !== root && this.labelled) born[root] = this.time
      if (!remap.has(body[i]!)) remap.set(body[i]!, root)
      body[i] = root
    }
    const renamed = new Set<number>()
    for (const key of contacts) {
      const a = remap.get(Math.floor(key / n)) ?? 0
      const b = remap.get(key % n) ?? 0
      if (a !== b) renamed.add(Math.min(a, b) * n + Math.max(a, b))
    }
    this.contacts = renamed
    this.labelled = true
    for (let i = 0; i < n; i++) young[i] = this.time - born[body[i]!]! < OIL.youngFor ? 1 : 0
    return droplets
  }
}
