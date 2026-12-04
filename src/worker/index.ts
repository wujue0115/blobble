import { MAX_SEC, MIN_SEC, type Histogram } from '../game/standing'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/**
 * POST { sec } counts one finish and answers with the whole histogram. Times
 * that are too fast, and finishes over the per-address rate limit, are not
 * counted but still get the histogram, so the page never has to care.
 */
async function finish(request: Request, env: Env) {
  let sec: unknown
  try {
    ;({ sec } = await request.json<{ sec?: unknown }>())
  } catch {
    return json({ error: 'invalid JSON' }, 400)
  }
  if (typeof sec !== 'number' || !Number.isInteger(sec) || sec < 0) {
    return json({ error: 'sec must be a whole number of seconds' }, 400)
  }

  const select = env.DB.prepare('SELECT sec, count FROM histogram ORDER BY sec')
  let counted = false
  if (sec >= MIN_SEC) {
    const ip = request.headers.get('cf-connecting-ip') ?? 'local'
    counted = (await env.FINISH_LIMIT.limit({ key: ip })).success
  }
  const rows = counted
    ? (
        await env.DB.batch<{ sec: number; count: number }>([
          env.DB.prepare(
            'INSERT INTO histogram (sec, count) VALUES (?, 1) ON CONFLICT(sec) DO UPDATE SET count = count + 1',
          ).bind(Math.min(sec, MAX_SEC)),
          select,
        ])
      )[1]!.results
    : (await select.all<{ sec: number; count: number }>()).results

  const histogram: Histogram = rows.map((r) => [r.sec, r.count])
  return json({ histogram, counted })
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
