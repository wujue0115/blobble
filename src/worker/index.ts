import {
  MAX_MS,
  MIN_MS,
  beatenShare,
  tallyAt,
  type Histogram,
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
 * it beat (and `best` beat), plus the per-second histogram for the chart.
 * Times that are too fast, and finishes over the per-address rate limit, are
 * not counted but are still ranked, so the page never has to care. Pages from
 * before milliseconds send { sec }; that counts at the middle of the second.
 *
 * D1 bills rows read, so nothing scans the per-millisecond table: the
 * per-second one (at most ~600 rows) ranks a time down to its second, and
 * only that second's rows of the per-millisecond one break the tie.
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

  /** Finishes in the same second as `t` that were slower or took the same millisecond. */
  const inSecond = (t: number) => {
    const capped = Math.min(t, MAX_MS)
    const from = Math.floor(capped / 1000) * 1000
    return env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN milliseconds > ?1 THEN count END), 0) AS slower,
              COALESCE(SUM(CASE WHEN milliseconds = ?1 THEN count END), 0) AS tied
         FROM histogram_milliseconds
        WHERE milliseconds BETWEEN ?2 AND ?3`,
    ).bind(capped, from, from + 999)
  }
  const capped = Math.min(ms, MAX_MS)
  // One batch is one transaction, so the two tables always count the same finishes.
  const writes = counted
    ? [
        env.DB.prepare(
          `INSERT INTO histogram_seconds (seconds, count) VALUES (?, 1)
             ON CONFLICT(seconds) DO UPDATE SET count = count + 1`,
        ).bind(Math.floor(capped / 1000)),
        env.DB.prepare(
          `INSERT INTO histogram_milliseconds (milliseconds, count) VALUES (?, 1)
             ON CONFLICT(milliseconds) DO UPDATE SET count = count + 1`,
        ).bind(capped),
      ]
    : []
  const results = (
    await env.DB.batch([
      ...writes,
      env.DB.prepare('SELECT seconds, count FROM histogram_seconds ORDER BY seconds'),
      inSecond(ms),
      ...(best === null ? [] : [inSecond(best)]),
    ])
  ).slice(writes.length)

  type Row = { seconds: number; count: number }
  type InSecondRow = { slower: number; tied: number }
  const histogram: Histogram = (results[0]!.results as Row[]).map((r) => [r.seconds, r.count])
  const share = (t: number | null, i: number) =>
    t === null
      ? null
      : beatenShare(tallyAt(histogram, t, (results[i]!.results as InSecondRow[])[0]!))
  const standing: Standing = { histogram, beaten: share(ms, 1), bestBeaten: share(best, 2) }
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
