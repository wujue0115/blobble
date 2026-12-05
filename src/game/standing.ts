/**
 * Where a time stands among every finish so far. The server keeps only how
 * many finishes took each tenth of a second (all in one row) and each whole
 * millisecond; it ranks a time against those and sends a chart of the spread.
 */

/** Finishes faster than this (ms) are not counted (no real bowl is that quick). */
export const MIN_MS = 3000
/** Slower finishes all count at this time (ms). */
export const MAX_MS = 600_000
/** Width of one bucket of the per-tenth counts, in ms. */
export const BUCKET_MS = 100
/** Buckets in the per-tenth counts, from 0 to MAX_MS. */
export const BUCKETS = MAX_MS / BUCKET_MS + 1
/** Below this many finishes a percentage says nothing, so none is shown. */
export const MIN_SAMPLE = 10

/** The bucket a time (ms) counts in. */
export const bucketOf = (ms: number) => Math.floor(Math.min(ms, MAX_MS) / BUCKET_MS)

/** How a time compares with every finish counted so far. */
export interface Tally {
  total: number
  slower: number
  tied: number
}

/**
 * Tallies a time (ms) against every finish: the per-tenth `counts` give the
 * total and the finishes a whole bucket or more slower, and `inBucket` the
 * finishes in the same bucket that were slower or took the same millisecond.
 */
export function tallyAt(
  counts: number[],
  ms: number,
  inBucket: { slower: number; tied: number },
): Tally {
  const bucket = bucketOf(ms)
  let total = 0
  let slower = inBucket.slower
  counts.forEach((count, i) => {
    total += count
    if (i > bucket) slower += count
  })
  return { total, slower, tied: inBucket.tied }
}

/**
 * Share of finishes (0–1) slower than the time, counting ties as half, or
 * null while there are too few finishes to say.
 */
export function beatenShare({ total, slower, tied }: Tally): number | null {
  if (total < MIN_SAMPLE) return null
  return (slower + tied / 2) / total
}

/** 0.873 → "87%". Rounded down, so nobody reads 100% unless they beat everyone. */
export const formatShare = (share: number) => `${Math.floor(share * 100)}%`

/** One bar of the chart. The first also holds every faster finish, the last every slower one. */
export interface Bin {
  /** ms, inclusive. */
  from: number
  /** ms, exclusive. */
  to: number
  count: number
}

/** Bar widths (ms) a chart may use; each reads well on its axis. */
const WIDTHS = [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 30_000, 60_000]

/**
 * Groups the per-tenth counts into at most `maxBins` equal bars spanning the
 * 5th to the 95th percentile, so a crowd of close times spreads across the
 * chart instead of filling one bar, and an odd fast or slow finish doesn't
 * stretch it. Empty when nothing has been counted.
 */
export function binCounts(counts: number[], maxBins = 20): Bin[] {
  const total = counts.reduce((s, c) => s + c, 0)
  if (total === 0) return []

  let lo = -1
  let hi = -1
  let seen = 0
  counts.forEach((c, i) => {
    seen += c
    if (lo < 0 && seen >= total * 0.05) lo = i
    if (hi < 0 && seen >= total * 0.95) hi = i
  })
  const from = lo * BUCKET_MS
  const to = (hi + 1) * BUCKET_MS
  const width =
    WIDTHS.find((w) => (to - Math.floor(from / w) * w) / w <= maxBins) ?? WIDTHS[WIDTHS.length - 1]!
  const start = Math.floor(from / width) * width
  const n = Math.max(1, Math.ceil((to - start) / width))

  const bins: Bin[] = Array.from({ length: n }, (_, i) => ({
    from: start + i * width,
    to: start + (i + 1) * width,
    count: 0,
  }))
  counts.forEach((c, i) => {
    if (c > 0) bins[binIndex(bins, i * BUCKET_MS)]!.count += c
  })
  return bins
}

/** The bar a time (ms) falls in. */
export function binIndex(bins: Bin[], ms: number) {
  const i = bins.findIndex((b) => ms < b.to)
  return i < 0 ? bins.length - 1 : i
}

/** What the server answers to a finish. */
export interface Standing {
  /** Finishes counted so far. */
  total: number
  bins: Bin[]
  /** Share of finishes this run beat. */
  beaten: number | null
  /** Share of finishes the player's best run beat, when one was sent. */
  bestBeaten: number | null
}

const isShare = (v: unknown) => v === null || (typeof v === 'number' && v >= 0 && v <= 1)
const isCount = (v: unknown) => Number.isInteger(v) && (v as number) >= 0

function isBin(value: unknown): value is Bin {
  if (typeof value !== 'object' || value === null) return false
  const b = value as Record<string, unknown>
  return (
    isCount(b.from) && isCount(b.to) && isCount(b.count) && (b.to as number) > (b.from as number)
  )
}

export function isStanding(value: unknown): value is Standing {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    isCount(v.total) &&
    Array.isArray(v.bins) &&
    v.bins.every(isBin) &&
    isShare(v.beaten) &&
    isShare(v.bestBeaten)
  )
}
