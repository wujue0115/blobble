import { isHistogram, type Histogram } from './standing'

/**
 * Counts a finish on the server and returns the histogram of every finish,
 * or null when the server can't be reached (the game works without it).
 */
export async function reportFinish(sec: number): Promise<Histogram | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}api/finish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sec }),
    })
    if (!res.ok) return null
    const data: { histogram?: unknown } = await res.json()
    return isHistogram(data.histogram) ? data.histogram : null
  } catch {
    return null
  }
}
