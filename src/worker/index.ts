import {
  BUCKETS,
  BUCKET_MS,
  MAX_MS,
  MIN_MS,
  beatenShare,
  binCounts,
  bucketOf,
  tallyAt,
  type Standing,
} from '../game/standing'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

const isWholeMs = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0

/**
 * POST { ms, best? } counts one finish and answers with the share of finishes
 * it beat (and `best` beat), plus the bars of a chart of the spread. Times
 * that are too fast, and finishes over the per-address rate limit, are not
 * counted but are still ranked, so the page never has to care. Pages from
 * before milliseconds send { sec }; that counts at the middle of the second.
 *
 * D1 bills rows read, so the counts per tenth of a second live in one row (a
 * JSON array): reading it ranks a time down to its tenth and draws the chart,
 * and only that tenth's rows of the per-millisecond table break the tie.
 */
async function finish(request: Request, env: Env) {
  let body: { ms?: unknown; best?: unknown; sec?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ error: 'invalid JSON' }, 400)
  }
  const ms = isWholeMs(body.ms) ? body.ms : isWholeMs(body.sec) ? body.sec * 1000 + 500 : null
  if (ms === null) return json({ error: 'ms must be a whole number of milliseconds' }, 400)
  const best = isWholeMs(body.best) ? body.best : null

  let counted = false
  if (ms >= MIN_MS) {
    const ip = request.headers.get('cf-connecting-ip') ?? 'local'
    counted = (await env.FINISH_LIMIT.limit({ key: ip })).success
  }

  /** Finishes in the same bucket as `t` that were slower or took the same millisecond. */
  const inBucket = (t: number) => {
    const from = bucketOf(t) * BUCKET_MS
    return env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN milliseconds > ?1 THEN count END), 0) AS slower,
              COALESCE(SUM(CASE WHEN milliseconds = ?1 THEN count END), 0) AS tied
         FROM histogram_milliseconds
        WHERE milliseconds BETWEEN ?2 AND ?3`,
    ).bind(Math.min(t, MAX_MS), from, from + BUCKET_MS - 1)
  }
  // One batch is one transaction, so the two tables always count the same finishes.
  const writes = counted
    ? [
        // The JSON path is built here: D1 binds numbers as reals, and '$[312.0]' is no path.
        env.DB.prepare(
          `UPDATE histogram_deciseconds
              SET counts = json_set(counts, ?1, json_extract(counts, ?1) + 1)
            WHERE id = 1`,
        ).bind(`$[${bucketOf(ms)}]`),
        env.DB.prepare(
          `INSERT INTO histogram_milliseconds (milliseconds, count) VALUES (?, 1)
             ON CONFLICT(milliseconds) DO UPDATE SET count = count + 1`,
        ).bind(Math.min(ms, MAX_MS)),
      ]
    : []
  const results = (
    await env.DB.batch([
      ...writes,
      env.DB.prepare('SELECT counts FROM histogram_deciseconds WHERE id = 1'),
      inBucket(ms),
      ...(best === null ? [] : [inBucket(best)]),
    ])
  ).slice(writes.length)

  type InBucketRow = { slower: number; tied: number }
  const row = (results[0]!.results as { counts: string }[])[0]
  const counts: number[] = row ? JSON.parse(row.counts) : Array.from({ length: BUCKETS }, () => 0)
  const share = (t: number | null, i: number) =>
    t === null ? null : beatenShare(tallyAt(counts, t, (results[i]!.results as InBucketRow[])[0]!))
  const standing: Standing = {
    total: counts.reduce((s, c) => s + c, 0),
    bins: binCounts(counts),
    beaten: share(ms, 1),
    bestBeaten: share(best, 2),
  }
  return json({ ...standing, counted })
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/finish') {
      if (request.method !== 'POST') {
        return new Response(null, { status: 405, headers: { allow: 'POST' } })
      }
      return finish(request, env)
    }
    if (pathname.startsWith('/api/')) return json({ error: 'not found' }, 404)
    return env.ASSETS.fetch(request)
  },
} satisfies ExportedHandler<Env>
