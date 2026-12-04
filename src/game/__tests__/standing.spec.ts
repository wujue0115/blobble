import { describe, expect, it } from 'vitest'
import {
  MAX_SEC,
  beatenShare,
  binHistogram,
  formatShare,
  isHistogram,
  type Histogram,
} from '../standing'

// 20 finishes: 2 at 10 s, 8 at 20 s, 6 at 30 s, 4 at 60 s.
const sample: Histogram = [
  [10, 2],
  [20, 8],
  [30, 6],
  [60, 4],
]

describe('beatenShare', () => {
  it('counts slower finishes and half the ties', () => {
    expect(beatenShare(sample, 20)).toBe((6 + 4 + 8 / 2) / 20)
    expect(beatenShare(sample, 15)).toBe(18 / 20)
    expect(beatenShare(sample, 5)).toBe(1)
    expect(beatenShare(sample, 99)).toBe(0)
  })

  it('treats anything past the cap as the last bucket', () => {
    const h: Histogram = [...sample, [MAX_SEC, 2]]
    expect(beatenShare(h, MAX_SEC + 500)).toBe(1 / 22)
  })

  it('says nothing while there are too few finishes', () => {
    expect(beatenShare([[10, 3]], 5)).toBeNull()
  })
})

describe('formatShare', () => {
  it('rounds down so 100% means beating everyone', () => {
    expect(formatShare(0.999)).toBe('99%')
    expect(formatShare(1)).toBe('100%')
    expect(formatShare(0.5)).toBe('50%')
  })
})

describe('binHistogram', () => {
  it('keeps every finish and finds the bin of the mark', () => {
    const { bins, markIndex } = binHistogram(sample, 30, 10)
    expect(bins.length).toBeLessThanOrEqual(10)
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(20)
    expect(bins[0]!.from).toBe(10)
    const b = bins[markIndex]!
    expect(30).toBeGreaterThanOrEqual(b.from)
    expect(30).toBeLessThan(b.to)
  })

  it('stretches the range to a mark slower than everyone', () => {
    const { bins, markIndex } = binHistogram(sample, 200, 10)
    expect(markIndex).toBe(bins.length - 1)
    expect(bins[bins.length - 1]!.to).toBeGreaterThan(200)
  })

  it('works on an empty histogram', () => {
    const { bins, markIndex } = binHistogram([], 42)
    expect(bins).toHaveLength(1)
    expect(markIndex).toBe(0)
  })
})

describe('isHistogram', () => {
  it('accepts [sec, count] pairs only', () => {
    expect(isHistogram(sample)).toBe(true)
    expect(isHistogram([])).toBe(true)
    for (const bad of [null, {}, [[1]], [[1, -1]], [['1', 2]], [[1.5, 2]]]) {
      expect(isHistogram(bad)).toBe(false)
    }
  })
})
