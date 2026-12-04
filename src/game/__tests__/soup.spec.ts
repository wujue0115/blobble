import { describe, expect, it } from 'vitest'
import { OIL, type Tip } from '../oil'
import { STEP, Soup, pourDroplets } from '../soup'

const run = (soup: Soup, seconds: number, tip: Tip | null = null) => {
  const events = []
  for (let t = 0; t < seconds; t += STEP) events.push(...soup.step(tip))
  return events
}

const centroidX = (soup: Soup) => {
  let x = 0
  for (let i = 0; i < soup.oil.count; i++) x += soup.oil.x[i]!
  return x / soup.oil.count
}

/** Fraction of the oil to the right of `x`. */
const shareBeyond = (soup: Soup, x: number) => {
  let n = 0
  for (let i = 0; i < soup.oil.count; i++) if (soup.oil.x[i]! > x) n++
  return n / soup.oil.count
}

/** Drags the chopstick from inside a droplet's edge to the right, easing in. */
function drag(speed: number) {
  const soup = new Soup({ droplets: [{ x: 0, y: 0, r: 0.08 }] })
  const tip: Tip = { x: 0.07, y: 0, vx: 0, vy: 0, down: true }
  let t = 0
  while (tip.x < 0.6) {
    tip.vx = speed * Math.min(1, t / 0.25)
    tip.x += tip.vx * STEP
    soup.step(tip)
    t += STEP
  }
  return soup
}

describe('pouring', () => {
  it('is reproducible from a seed', () => {
    expect(pourDroplets({ seed: 42 })).toEqual(pourDroplets({ seed: 42 }))
  })

  it('starts with separate droplets inside the bowl', () => {
    const droplets = pourDroplets({ seed: 7, count: 20 })
    const soup = new Soup({ droplets })
    expect(soup.dropCount).toBe(20)
    for (const d of droplets) expect(Math.hypot(d.x, d.y) + d.r).toBeLessThan(1)
  })
})

describe('oil droplets', () => {
  it('hold together on their own, big and small', () => {
    const soup = new Soup({
      droplets: [
        { x: -0.4, y: 0, r: 0.1 },
        { x: 0.4, y: 0, r: OIL.spacing * 1.6 },
      ],
    })
    run(soup, 4)
    expect(soup.dropCount).toBe(2)
  })

  it('never gain or lose oil', () => {
    const soup = new Soup({ seed: 3 })
    const n = soup.oil.count
    run(soup, 1, { x: 0, y: 0, vx: 2, vy: 0, down: true })
    expect(soup.oil.count).toBe(n)
    for (let i = 0; i < n; i++) expect(Number.isFinite(soup.oil.x[i]!)).toBe(true)
  })

  it('merge when pushed together', () => {
    const r = 0.06
    const soup = new Soup({
      droplets: [
        { x: -r - 0.02, y: 0, r },
        { x: r + 0.02, y: 0, r },
      ],
    })
    run(soup, 0.5)
    expect(soup.dropCount).toBe(2)
    const tip: Tip = { x: r + 0.065, y: 0, vx: -0.25, vy: 0, down: true }
    const events = []
    for (let t = 0; t < 1.5; t += STEP) {
      if (tip.x > 0) tip.x += tip.vx * STEP
      else tip.down = false
      events.push(...soup.step(tip))
    }
    expect(soup.dropCount).toBe(1)
    expect(events.some((e) => e.type === 'merge')).toBe(true)
  })

  it('stay inside the bowl', () => {
    const soup = new Soup({ droplets: [{ x: 0.85, y: 0, r: 0.08 }] })
    run(soup, 1, { x: 0.6, y: 0, vx: 0.8, vy: 0, down: true })
    for (let i = 0; i < soup.oil.count; i++) {
      expect(Math.hypot(soup.oil.x[i]!, soup.oil.y[i]!)).toBeLessThanOrEqual(1)
    }
  })
})

/** Two droplets drifting into each other, with the given chance that their film holds. */
function touching(stickChance: number) {
  const r = 0.06
  const soup = new Soup({
    droplets: [
      { x: -r - 0.012, y: 0, r },
      { x: r + 0.012, y: 0, r },
    ],
    stickChance,
  })
  const { x, vx, count } = soup.oil
  for (let i = 0; i < count; i++) vx[i] = (x[i]! < 0 ? 1 : -1) * 0.04 * STEP
  return soup
}

describe('soup film between droplets', () => {
  it('can hold two touching droplets apart along a seam', () => {
    const soup = touching(1)
    run(soup, 3)
    expect(soup.dropCount).toBe(2)
    expect(soup.oil.contacts.size).toBe(1)
    expect(soup.oil.film.some((f) => f !== 0)).toBe(true)
  })

  it('usually drains quickly so the droplets merge', () => {
    const soup = touching(0)
    const events = run(soup, 3)
    expect(soup.dropCount).toBe(1)
    expect(events.some((e) => e.type === 'merge')).toBe(true)
  })

  it('breaks when a chopstick pokes the seam', () => {
    const soup = touching(1)
    run(soup, 2)
    expect(soup.dropCount).toBe(2)
    const tip: Tip = { x: 0, y: -0.12, vx: 0, vy: 0.2, down: true }
    const events = []
    for (let t = 0; t < 1.5; t += STEP) {
      tip.y += tip.vy * STEP
      events.push(...soup.step(tip))
    }
    expect(soup.dropCount).toBe(1)
    expect(events.some((e) => e.type === 'merge')).toBe(true)
  })
})

describe('chopstick', () => {
  it('drags a whole droplet along when moved slowly (oil wets it)', () => {
    const soup = drag(0.5)
    expect(soup.dropCount).toBe(1)
    expect(shareBeyond(soup, 0.3)).toBeGreaterThan(0.95)
  })

  it('tears oil off when moved a bit too fast', () => {
    const soup = drag(1.5)
    const carried = shareBeyond(soup, 0.3)
    expect(carried).toBeLessThan(0.5)
    expect(soup.dropCount).toBeGreaterThanOrEqual(1)
  })

  it('slides through without carrying oil when swiped fast', () => {
    const soup = drag(3)
    expect(shareBeyond(soup, 0.3)).toBeLessThan(0.05)
  })

  it('does nothing while lifted out of the soup', () => {
    const soup = new Soup({ droplets: [{ x: 0, y: 0, r: 0.08 }] })
    const before = centroidX(soup)
    run(soup, 0.5, { x: 0, y: 0, vx: 1, vy: 0, down: false })
    expect(Math.abs(centroidX(soup) - before)).toBeLessThan(0.02)
  })
})
