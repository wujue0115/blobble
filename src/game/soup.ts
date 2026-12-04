import { OIL, OilSim, PARTICLE_AREA, STEP, type SoupEvent, type Tip } from './oil'
import { WaterGrid } from './water'

export { STEP, type SoupEvent, type Tip }

export const SOUP = {
  /** Width of the water dragged along by the chopstick. */
  stirRadius: 0.09,
  stirStrength: 0.3,
  /** A thin chopstick only drags a boundary layer of water along at part of its speed. */
  stirCarry: 0.5,
  /** Water velocity damping per second. */
  waterDamping: 3.5,
  /** Slow convection current. */
  swirl: 0.03,
  /** Droplets smaller than this many particles don't count (stray specks). */
  minDroplet: 3,
  /**
   * Chance that two touching droplets stick together instead of merging: the
   * soup film between them holds until a chopstick pokes the seam.
   */
  stickChance: 0.35,
  /** How long (s) a sticky film holds on its own. */
  stickLife: [5, 12],
  /** How long (s) any other film takes to drain before the droplets merge. */
  drainLife: [0.08, 0.3],
} as const

/** Small deterministic PRNG so a bowl can be reproduced from a seed. */
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface Droplet {
  x: number
  y: number
  r: number
}

/** Fills a disc with hexagonally packed particles. */
export function dropletPoints({ x, y, r }: Droplet, out: number[] = []) {
  const s = OIL.spacing
  const rowH = s * (Math.sqrt(3) / 2)
  const rows = Math.ceil(r / rowH)
  for (let j = -rows; j <= rows; j++) {
    const cols = Math.ceil(r / s) + 1
    for (let i = -cols; i <= cols; i++) {
      const px = (i + (j & 1) * 0.5) * s
      const py = j * rowH
      if (px * px + py * py <= (r - s * 0.35) ** 2) out.push(x + px, y + py)
    }
  }
  if (out.length === 0) out.push(x, y)
  return out
}

export interface FilmOptions {
  /** Overrides SOUP.stickChance. */
  stickChance?: number
}

export interface BowlOptions extends FilmOptions {
  seed: number
  count?: number
  /** Sum of droplet r²; the final merged droplet has radius ≈ sqrt(totalArea). */
  totalArea?: number
}

/** Scatters droplets of varied size across the bowl, none touching. */
export function pourDroplets({ seed, count = 22, totalArea = 0.1 }: BowlOptions): Droplet[] {
  const rand = mulberry32(seed)
  const raw = Array.from({ length: count }, () => 0.3 + rand() ** 2)
  const scale = Math.sqrt(totalArea / raw.reduce((s, r) => s + r * r, 0))
  const radii = raw.map((r) => Math.max(OIL.spacing * 1.6, r * scale)).sort((a, b) => b - a)

  const placed: Droplet[] = []
  for (const r of radii) {
    for (let attempt = 0; attempt < 500; attempt++) {
      const angle = rand() * Math.PI * 2
      const dist = Math.sqrt(rand()) * (0.9 - r)
      const x = Math.cos(angle) * dist
      const y = Math.sin(angle) * dist
      const clear = placed.every((o) => Math.hypot(o.x - x, o.y - y) > r + o.r + 0.06)
      if (clear || attempt === 499) {
        placed.push({ x, y, r })
        break
      }
    }
  }
  return placed
}

export class Soup {
  readonly oil: OilSim
  readonly water = new WaterGrid(48)
  time = 0
  /** Number of droplets big enough to count. */
  dropCount = 0
  private steps = 0
  private prevLabels: Int32Array
  private sizes: Int32Array
  /** Films between touching droplets: key from OilSim.contacts → seconds left. */
  private films = new Map<number, number>()
  private rand: () => number

  private stickChance: number

  constructor(opts: BowlOptions | ({ droplets: Droplet[] } & FilmOptions)) {
    this.stickChance = opts.stickChance ?? SOUP.stickChance
    const droplets = 'droplets' in opts ? opts.droplets : pourDroplets(opts)
    this.rand = mulberry32(('seed' in opts ? opts.seed : 1) ^ 0x5eed)
    const points: number[] = []
    for (const d of droplets) dropletPoints(d, points)
    this.oil = new OilSim(points)
    this.sizes = new Int32Array(this.oil.count)
    this.oil.label()
    this.prevLabels = this.oil.labels.slice()
    this.dropCount = this.countDroplets(this.oil.labels)
  }

  get isComplete() {
    return this.dropCount === 1
  }

  step(tip: Tip | null): SoupEvent[] {
    this.time += STEP
    this.steps++

    // Water runs at half the oil rate; it is smooth enough for that.
    if (this.steps % 2 === 0) {
      if (tip?.down && Math.hypot(tip.x, tip.y) < 1) {
        const c = SOUP.stirCarry
        this.water.stir(tip.x, tip.y, tip.vx * c, tip.vy * c, SOUP.stirRadius, SOUP.stirStrength)
      }
      this.water.step(STEP * 2, SOUP.waterDamping, SOUP.swirl)
    }

    this.oil.step(tip, this.water)

    if (this.steps % 6 !== 0) return []
    this.drainFilms(STEP * 6)
    this.oil.label()
    const events = this.diffLabels()
    this.prevLabels.set(this.oil.labels)
    return events
  }

  /** Ages the films between touching droplets and merges those that have drained. */
  private drainFilms(dt: number) {
    const { oil, films, rand } = this
    const n = oil.count
    for (const key of films.keys()) if (!oil.contacts.has(key)) films.delete(key)
    for (const key of oil.contacts) {
      const a = Math.floor(key / n)
      const b = key % n
      // A piece that has just torn off slides away from its parent.
      if (oil.isYoung(a) || oil.isYoung(b)) continue
      let left = films.get(key)
      if (left === undefined) {
        const [lo, hi] = rand() < this.stickChance ? SOUP.stickLife : SOUP.drainLife
        left = lo + rand() * (hi - lo)
      }
      left -= dt
      if (left > 0) films.set(key, left)
      else {
        films.delete(key)
        oil.fuse(a, b)
      }
    }
  }

  private countDroplets(labels: Int32Array) {
    this.sizes.fill(0)
    for (let i = 0; i < labels.length; i++) this.sizes[labels[i]!]!++
    let n = 0
    for (let i = 0; i < this.sizes.length; i++) if (this.sizes[i]! >= SOUP.minDroplet) n++
    return n
  }

  /** Compares droplet labels with the previous labelling to find merges and splits. */
  private diffLabels(): SoupEvent[] {
    const { labels, x, y } = this.oil
    const prev = this.prevLabels
    const events: SoupEvent[] = []
    const before = this.dropCount
    this.dropCount = this.countDroplets(labels)
    if (this.dropCount === before) return events

    // For each new droplet, which old droplets fed into it (and the reverse).
    const sources = new Map<number, Map<number, number>>()
    const targets = new Map<number, Set<number>>()
    for (let i = 0; i < labels.length; i++) {
      const now = labels[i]!
      const was = prev[i]!
      let m = sources.get(now)
      if (!m) sources.set(now, (m = new Map()))
      m.set(was, (m.get(was) ?? 0) + 1)
      let t = targets.get(was)
      if (!t) targets.set(was, (t = new Set()))
      t.add(now)
    }

    for (const [now, from] of sources) {
      const size = this.sizes[now]!
      if (size < SOUP.minDroplet) continue
      const big = [...from.entries()].filter(([, c]) => c >= SOUP.minDroplet)
      if (big.length < 2) continue
      // Locate the merge at the smaller part, which is where the "plop" happens.
      big.sort((a, b) => b[1] - a[1])
      const absorbed = new Set(big.slice(1).map(([l]) => l))
      let sx = 0
      let sy = 0
      let c = 0
      for (let i = 0; i < labels.length; i++) {
        if (labels[i] === now && absorbed.has(prev[i]!)) {
          sx += x[i]!
          sy += y[i]!
          c++
        }
      }
      if (c) events.push({ type: 'merge', x: sx / c, y: sy / c, r: radiusFor(size) })
    }

    for (const [, to] of targets) {
      const parts = [...to].filter((l) => this.sizes[l]! >= SOUP.minDroplet)
      if (parts.length < 2) continue
      const i = labels.findIndex((l) => l === parts[1])
      if (i >= 0)
        events.push({ type: 'split', x: x[i]!, y: y[i]!, r: radiusFor(this.sizes[parts[1]!]!) })
    }
    return events
  }
}

export const radiusFor = (particles: number) => Math.sqrt((particles * PARTICLE_AREA) / Math.PI)
