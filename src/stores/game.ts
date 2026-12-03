import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'

const MUTE_KEY = 'blobble:muted'
const BEST_KEY = 'blobble:best-time'
// Scores used to be stroke counts; drop the old record.
localStorage.removeItem('blobble:best-strokes')

const randomSeed = () => Math.floor(Math.random() * 2 ** 31)

/** Bowl seeds travel in links as short base-36 strings (`?bowl=k3x9a`). */
export function parseSeed(text: string | null): number | null {
  if (!text || !/^[0-9a-z]{1,7}$/.test(text)) return null
  const seed = parseInt(text, 36)
  return seed < 2 ** 31 ? seed : null
}

/** Whole seconds as m:ss. */
export function formatTime(seconds: number) {
  const s = Math.floor(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function readLink() {
  const params = new URLSearchParams(location.search)
  const seed = parseSeed(params.get('bowl'))
  const seconds = Number(params.get('t'))
  return {
    seed,
    challenge: seed !== null && Number.isInteger(seconds) && seconds > 0 ? seconds : null,
  }
}

export const useGameStore = defineStore('game', () => {
  const link = readLink()
  /** Changing the seed pours a fresh bowl. */
  const seed = ref(link.seed ?? randomSeed())
  /** Seconds a friend needed for this bowl, when opened from their link. */
  const challenge = ref(link.challenge)
  const blobCount = ref(0)
  const startedAt = ref<number | null>(null)
  const finishedAt = ref<number | null>(null)
  const muted = ref(localStorage.getItem(MUTE_KEY) === '1')
  /** Fastest finish, in whole seconds. */
  const bestTime = ref<number | null>(Number(localStorage.getItem(BEST_KEY)) || null)

  const isStarted = computed(() => startedAt.value !== null)
  const isFinished = computed(() => finishedAt.value !== null)
  /** Whole seconds from the first touch to the finish. */
  const finalTime = computed(() =>
    startedAt.value !== null && finishedAt.value !== null
      ? Math.floor((finishedAt.value - startedAt.value) / 1000)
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
    // A sub-second finish rounds to 0; keep it, but store at least 1 so it reads back.
    if (time !== null && (bestTime.value === null || time < bestTime.value)) {
      bestTime.value = time
      localStorage.setItem(BEST_KEY, String(Math.max(1, time)))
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
    isStarted,
    isFinished,
    finalTime,
    newBowl,
    start,
    finish,
  }
})
