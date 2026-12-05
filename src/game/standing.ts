/**
 * Where a time stands among every finish so far. The server keeps only how
 * many finishes took each whole second and each whole millisecond; it ranks a
 * time against those and sends the per-second histogram for the chart.
 */

/** Finishes faster than this (ms) are not counted (no real bowl is that quick). */
export const MIN_MS = 3000
/** Slower finishes all count at this time (ms). */
export const MAX_MS = 600_000
/** The chart's last bucket, in seconds. */
export const MAX_SEC = MAX_MS / 1000
/** Below this many finishes a percentage says nothing, so none is shown. */
export const MIN_SAMPLE = 10

/** [seconds, finishes] pairs, sorted by seconds, for the chart. */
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

/** How a time compares with every finish counted so far. */
export interface Tally {
  total: number
  slower: number
  tied: number
}

/**
 * Tallies a time (ms) against every finish: the per-second histogram gives the
 * total and the finishes a whole second or more slower, and `inSecond` the
 * finishes in the same second that were slower or took the same millisecond.
 */
export function tallyAt(
  histogram: Histogram,
  ms: number,
  inSecond: { slower: number; tied: number },
): Tally {
  const sec = Math.floor(Math.min(ms, MAX_MS) / 1000)
  let total = 0
  let slower = inSecond.slower
  for (const [s, count] of histogram) {
    total += count
    if (s > sec) slower += count
  }
  return { total, slower, tied: inSecond.tied }
}

/**
 * Share of finishes (0–1) slower than the time, counting ties as half, or
 * null while there are too few finishes to say.
 */
export function beatenShare({ total, slower, tied }: Tally): number | null {
  if (total < MIN_SAMPLE) return null
  return (slower + tied / 2) / total
}

/** What the server answers to a finish. */
export interface Standing {
  histogram: Histogram
  /** Share of finishes this run beat. */
  beaten: number | null
  /** Share of finishes the player's best run beat, when one was sent. */
  bestBeaten: number | null
}

const isShare = (v: unknown) => v === null || (typeof v === 'number' && v >= 0 && v <= 1)

export function isStanding(value: unknown): value is Standing {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return isHistogram(v.histogram) && isShare(v.beaten) && isShare(v.bestBeaten)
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
