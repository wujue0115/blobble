/**
 * Tiny synthesized sound effects, so the game ships without audio files.
 * The AudioContext is created lazily on the first user gesture.
 */
export class SoupAudio {
  private ctx: AudioContext | null = null
  private lastPlop = 0
  muted = false

  /**
   * Call from a pointer/keyboard handler: browsers only allow audio after a
   * gesture. Returns true once audio is running.
   */
  unlock() {
    if (!this.ctx) this.ctx = new AudioContext()
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx.state === 'running'
  }

  private ready() {
    return !this.muted && this.ctx && this.ctx.state === 'running' ? this.ctx : null
  }

  private tone(
    ctx: AudioContext,
    type: OscillatorType,
    from: number,
    to: number,
    start: number,
    duration: number,
    volume: number,
  ) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, start)
    osc.frequency.exponentialRampToValueAtTime(to, start + duration)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.006)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + duration + 0.02)
  }

  /** The satisfying "plop" when two blobs join. Bigger blobs sound deeper. */
  plop(radius: number) {
    const ctx = this.ready()
    if (!ctx) return
    const now = ctx.currentTime
    if (now - this.lastPlop < 0.035) return
    this.lastPlop = now
    const base = Math.min(950, Math.max(220, 1100 - radius * 2200))
    const jitter = 0.92 + Math.random() * 0.16
    this.tone(ctx, 'sine', base * jitter, base * 0.45, now, 0.14, 0.22)
  }

  /** A quick wet "blip" when a blob is cut in two. */
  split() {
    const ctx = this.ready()
    if (!ctx) return
    const now = ctx.currentTime
    this.tone(ctx, 'triangle', 1300, 2100, now, 0.07, 0.08)
  }

  /** A little chime when the whole bowl is one blob. */
  win() {
    const ctx = this.ready()
    if (!ctx) return
    const now = ctx.currentTime
    ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(ctx, 'sine', f, f * 0.995, now + i * 0.11, 0.5, 0.15)
    })
  }

  dispose() {
    void this.ctx?.close()
    this.ctx = null
  }
}
