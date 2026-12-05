import { describe, expect, it } from 'vitest'
import {
  BUCKETS,
  MAX_MS,
  beatenShare,
  binCounts,
  binIndex,
  bucketOf,
  formatShare,
  isStanding,
  tallyAt,
} from '../standing'

/** Per-tenth counts with `count` finishes at each of the given times (ms). */
function countsOf(entries: [ms: number, count: number][]) {
  const counts = Array.from({ length: BUCKETS }, () => 0)
  for (const [ms, count] of entries) counts[bucketOf(ms)]! += count
  return counts
}

// 20 finishes: 2 at 10 s, 8 at 20.2 s, 6 at 30 s, 4 at 60 s.
const sample = countsOf([
  [10_000, 2],
  [20_250, 8],
  [30_000, 6],
  [60_000, 4],
])

describe('bucketOf', () => {
  it('puts a time in its tenth of a second, and anything past the cap in the last', () => {
    expect(bucketOf(31_207)).toBe(312)
    expect(bucketOf(31_299)).toBe(312)
    expect(bucketOf(MAX_MS + 5000)).toBe(BUCKETS - 1)
  })
})

describe('tallyAt', () => {
  it('adds the finishes a whole tenth slower to those slower within the tenth', () => {
    // 20.2 s holds 8 finishes; 3 of them were slower than 20.250 s, 1 took exactly that.
    expect(tallyAt(sample, 20_250, { slower: 3, tied: 1 })).toEqual({
      total: 20,
      slower: 6 + 4 + 3,
      tied: 1,
    })
  })

  it('ranks times past the cap in the last tenth', () => {
    const counts = countsOf([[MAX_MS, 2]])
    expect(tallyAt(counts, MAX_MS + 5000, { slower: 0, tied: 2 })).toEqual({
      total: 2,
      slower: 0,
      tied: 2,
    })
  })
})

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

describe('formatShare', () => {
  it('rounds down so 100% means beating everyone', () => {
    expect(formatShare(0.999)).toBe('99%')
    expect(formatShare(1)).toBe('100%')
    expect(formatShare(0.5)).toBe('50%')
  })
})

describe('binCounts', () => {
  it('keeps every finish, in equal bars of a width that reads well', () => {
    const bins = binCounts(sample)
    expect(bins.length).toBeLessThanOrEqual(20)
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(20)
    const width = bins[0]!.to - bins[0]!.from
    expect([100, 200, 500, 1000, 2000, 5000, 10_000]).toContain(width)
    for (const b of bins) expect(b.to - b.from).toBe(width)
  })

  it('spreads a crowd of close times across tenths of a second', () => {
    // 100 finishes between 20.0 and 21.9 s, plus one slow outlier.
    const entries: [number, number][] = Array.from({ length: 20 }, (_, i) => [20_000 + i * 100, 5])
    const bins = binCounts(countsOf([...entries, [200_000, 1]]))
    expect(bins[0]!.to - bins[0]!.from).toBe(100)
    expect(bins.length).toBeGreaterThanOrEqual(15)
    // The outlier lands in the last bar instead of stretching the chart.
    expect(bins[bins.length - 1]!.to).toBeLessThan(30_000)
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(101)
  })

  it('is empty before anything is counted', () => {
    expect(binCounts(Array.from({ length: BUCKETS }, () => 0))).toEqual([])
  })
})

describe('binIndex', () => {
  it('finds the bar of a time, with the ends holding everything beyond', () => {
    const bins = [
      { from: 10_000, to: 11_000, count: 1 },
      { from: 11_000, to: 12_000, count: 1 },
    ]
    expect(binIndex(bins, 5000)).toBe(0)
    expect(binIndex(bins, 11_500)).toBe(1)
    expect(binIndex(bins, 99_000)).toBe(1)
  })
})

describe('isStanding', () => {
  it('accepts a total, bars and two shares, each null or 0–1', () => {
    const bins = [{ from: 0, to: 100, count: 3 }]
    expect(isStanding({ total: 3, bins, beaten: 0.5, bestBeaten: null })).toBe(true)
    for (const bad of [
      null,
      { total: 3, bins, beaten: 0.5 },
      { total: 3, bins, beaten: 2, bestBeaten: null },
      { total: 3, bins: [{ from: 100, to: 100, count: 1 }], beaten: null, bestBeaten: null },
      { total: -1, bins, beaten: null, bestBeaten: null },
    ]) {
      expect(isStanding(bad)).toBe(false)
    }
  })
})
