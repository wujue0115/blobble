import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { reportFinish } from '@/game/report'
import type { Standing } from '@/game/standing'

const BEST_KEY = 'blobble:best-ms'
const MUTE_KEY = 'blobble:muted'
// Scores used to be stroke counts; drop the old record.
localStorage.removeItem('blobble:best-strokes')
// Best times used to be whole seconds; carry the old one over.
const oldBest = Number(localStorage.getItem('blobble:best-time'))
if (oldBest && !localStorage.getItem(BEST_KEY)) localStorage.setItem(BEST_KEY, String(oldBest * 1000))
localStorage.removeItem('blobble:best-time')

const randomSeed = () => Math.floor(Math.random() * 2 ** 31)

/** Bowl seeds travel in links as short base-36 strings (`?bowl=k3x9a`). */
export function parseSeed(text: string | null): number | null {
  if (!text || !/^[0-9a-z]{1,7}$/.test(text)) return null
  const seed = parseInt(text, 36)
  return seed < 2 ** 31 ? seed : null
}

/** Whole seconds as m:ss. */
export function formatSeconds(seconds: number) {
  const s = Math.floor(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Milliseconds as m:ss.t, rounded down to the tenth. */
export function formatTenths(ms: number) {
  const t = Math.floor(ms / 100)
  return `${formatSeconds(t / 10)}.${t % 10}`
}

/** Milliseconds as m:ss.mmm. */
export function formatTime(ms: number) {
  const t = Math.floor(ms)
  return `${formatSeconds(t / 1000)}.${String(t % 1000).padStart(3, '0')}`
}

/** Milliseconds from the `t` link parameter: seconds, with up to three decimals. */
export function parseLinkTime(text: string | null): number | null {
  if (!text || !/^\d{1,6}(\.\d{1,3})?$/.test(text)) return null
  const ms = Math.round(Number(text) * 1000)
  return ms > 0 ? ms : null
}

function readLink() {
  const params = new URLSearchParams(location.search)
  const seed = parseSeed(params.get('bowl'))
  return { seed, challenge: seed !== null ? parseLinkTime(params.get('t')) : null }
}

export const useGameStore = defineStore('game', () => {
  const link = readLink()
  /** Changing the seed pours a fresh bowl. */
  const seed = ref(link.seed ?? randomSeed())
  /** Milliseconds a friend needed for this bowl, when opened from their link. */
  const challenge = ref(link.challenge)
  const blobCount = ref(0)
  const startedAt = ref<number | null>(null)
  const finishedAt = ref<number | null>(null)
  /**
   * Sound starts off: a phone only lets a page play audio once a finger has
   * lifted, so the first stroke would be silent anyway. Turning it on is a
   * tap, which also lets the audio start, and the choice is remembered.
   */
  const muted = ref(localStorage.getItem(MUTE_KEY) !== '0')
  /** Fastest finish, in milliseconds. */
  const bestTime = ref<number | null>(Number(localStorage.getItem(BEST_KEY)) || null)
  /** Where this finish stands among every player's, from the server; null until it answers. */
  const standing = ref<Standing | null>(null)

  const isStarted = computed(() => startedAt.value !== null)
  const isFinished = computed(() => finishedAt.value !== null)
  /** Whole milliseconds from the first touch to the finish. */
  const finalTime = computed(() =>
    startedAt.value !== null && finishedAt.value !== null
      ? Math.floor(finishedAt.value - startedAt.value)
      : null,
  )

  watch(muted, (value) => localStorage.setItem(MUTE_KEY, value ? '1' : '0'))

  // Keep the address bar pointing at the bowl on screen, so copying it shares this bowl.
  watch(
    [seed, challenge],
    () => {
      const url = new URL(location.href)
      url.searchParams.set('bowl', seed.value.toString(36))
      url.searchParams.delete('s')
      if (challenge.value === null) url.searchParams.delete('t')
      history.replaceState(history.state, '', url)
    },
    { immediate: true },
  )

  function newBowl() {
    seed.value = randomSeed()
    challenge.value = null
    startedAt.value = null
    finishedAt.value = null
  }

  /** The clock starts at the first touch inside the bowl. */
  function start() {
    if (isFinished.value) return
    startedAt.value ??= performance.now()
  }

  function finish() {
    if (isFinished.value) return
    finishedAt.value = performance.now()
    const time = finalTime.value
    // Store at least 1 so a 0 ms finish still reads back.
    if (time !== null && (bestTime.value === null || time < bestTime.value)) {
      bestTime.value = time
      localStorage.setItem(BEST_KEY, String(Math.max(1, time)))
    }
    if (time !== null) {
      void reportFinish(time, bestTime.value).then((s) => {
        if (s) standing.value = s
      })
    }
  }

  return {
    seed,
    challenge,
    blobCount,
    startedAt,
    finishedAt,
    muted,
    bestTime,
    standing,
    isStarted,
    isFinished,
    finalTime,
    newBowl,
    start,
    finish,
  }
})
