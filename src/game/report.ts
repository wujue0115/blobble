import { isStanding, type Standing } from './standing'

/**
 * Counts a finish (ms) on the server and returns where it, and the player's
 * best time, stand among every finish, or null when the server can't be
 * reached (the game works without it).
 */
export async function reportFinish(ms: number, best: number | null): Promise<Standing | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}api/finish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(best === null ? { ms } : { ms, best }),
    })
    if (!res.ok) return null
    const data: unknown = await res.json()
    return isStanding(data) ? data : null
  } catch {
    return null
  }
}
