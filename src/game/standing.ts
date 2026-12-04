/**
 * Where a time stands among every finish so far. The server keeps only a
 * histogram: how many finishes took each whole number of seconds.
 */

/** Finishes faster than this are not counted (no real bowl is that quick). */
export const MIN_SEC = 3
/** Slower finishes all count in this last bucket. */
export const MAX_SEC = 600
/** Below this many finishes a percentage says nothing, so none is shown. */
export const MIN_SAMPLE = 10

/** [seconds, finishes] pairs, sorted by seconds. */
export type Histogram = [sec: number, count: number][]

export function isHistogram(value: unknown): value is Histogram {
  return (
    Array.isArray(value) &&
    value.every(
      (row) =>
        Array.isArray(row) &&
        row.length === 2 &&
        Number.isInteger(row[0]) &&
        Number.isInteger(row[1]) &&
        row[1] >= 0,
    )
  )
}

/**
 * Share of finishes (0–1) slower than `sec`, counting ties as half, or null
 * while there are too few finishes to say.
 */
export function beatenShare(histogram: Histogram, sec: number): number | null {
  const s = Math.min(sec, MAX_SEC)
  let total = 0
  let slower = 0
  let tied = 0
  for (const [t, count] of histogram) {
    total += count
    if (t > s) slower += count
    else if (t === s) tied += count
  }
  if (total < MIN_SAMPLE) return null
  return (slower + tied / 2) / total
}

/** 0.873 → "87%". Rounded down, so nobody reads 100% unless they beat everyone. */
export const formatShare = (share: number) => `${Math.floor(share * 100)}%`

export interface Bin {
  /** Seconds, inclusive. */
  from: number
  /** Seconds, exclusive. */
  to: number
  count: number
}

/**
 * Groups the histogram into at most `maxBins` equal bins for a chart, from the
 * fastest finish to the 95th percentile (or `mark`, if slower); the last bin
 * also holds everything slower. Returns the bins and the one `mark` falls in.
 */
export function binHistogram(histogram: Histogram, mark: number, maxBins = 20) {
  const m = Math.min(Math.max(mark, 0), MAX_SEC)
  const sorted = histogram.filter(([, c]) => c > 0).sort((a, b) => a[0] - b[0])
  const total = sorted.reduce((s, [, c]) => s + c, 0)

  let p95 = m
  let seen = 0
  for (const [t, c] of sorted) {
    seen += c
    if (seen >= total * 0.95) {
      p95 = t
      break
    }
  }
  const lower = Math.min(sorted[0]?.[0] ?? m, m)
  const upper = Math.max(p95, m) + 1
  const width = Math.max(1, Math.ceil((upper - lower) / maxBins))
  const n = Math.ceil((upper - lower) / width)

  const indexOf = (t: number) => Math.min(Math.floor((t - lower) / width), n - 1)
  const bins: Bin[] = Array.from({ length: n }, (_, i) => ({
    from: lower + i * width,
    to: lower + (i + 1) * width,
    count: 0,
  }))
  for (const [t, c] of sorted) bins[indexOf(t)]!.count += c
  return { bins, markIndex: indexOf(m) }
}
