import { describe, expect, it } from 'vitest'
import {
  MAX_SEC,
  beatenShare,
  binHistogram,
  formatShare,
  isHistogram,
  isStanding,
  tallyAt,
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
    expect(beatenShare({ total: 20, slower: 10, tied: 8 })).toBe((10 + 8 / 2) / 20)
    expect(beatenShare({ total: 20, slower: 20, tied: 0 })).toBe(1)
    expect(beatenShare({ total: 20, slower: 0, tied: 0 })).toBe(0)
  })

  it('says nothing while there are too few finishes', () => {
    expect(beatenShare({ total: 3, slower: 3, tied: 0 })).toBeNull()
  })
})

describe('tallyAt', () => {
  it('adds the finishes a whole second slower to those slower within the second', () => {
    // 20 s holds 8 finishes; 3 of them were slower than 20.250 s, 1 took exactly that.
    expect(tallyAt(sample, 20_250, { slower: 3, tied: 1 })).toEqual({
      total: 20,
      slower: 6 + 4 + 3,
      tied: 1,
    })
  })

  it('ranks times past the cap in the last second', () => {
    const h: Histogram = [...sample, [MAX_SEC, 2]]
    expect(tallyAt(h, MAX_SEC * 1000 + 5000, { slower: 0, tied: 2 })).toEqual({
      total: 22,
      slower: 0,
      tied: 2,
    })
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

describe('isStanding', () => {
  it('accepts a histogram with two shares, each null or 0–1', () => {
    expect(isStanding({ histogram: sample, beaten: 0.5, bestBeaten: null })).toBe(true)
    for (const bad of [
      null,
      { histogram: sample, beaten: 0.5 },
      { histogram: sample, beaten: 2, bestBeaten: null },
      { histogram: [[1]], beaten: null, bestBeaten: null },
    ]) {
      expect(isStanding(bad)).toBe(false)
    }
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
