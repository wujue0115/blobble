<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import { useTheme } from '@/composables/theme'
import SharePanel from '@/components/SharePanel.vue'
import SoupBowl from '@/components/SoupBowl.vue'
import TimeHistogram from '@/components/TimeHistogram.vue'
import { MIN_SAMPLE, formatShare } from '@/game/standing'
import { formatTime, useGameStore } from '@/stores/game'

const game = useGameStore()
const { theme, toggleTheme } = useTheme()
const now = ref(performance.now())
let frame = 0

const elapsed = computed(() => {
  if (game.startedAt === null) return 0
  return (game.finishedAt ?? now.value) - game.startedAt
})

const elapsedText = computed(() => formatTime(elapsed.value))

const bowl = useTemplateRef<InstanceType<typeof SoupBowl>>('bowl')
const captureBowl = () => bowl.value?.capture() ?? null

// Keep the bowl clear of the header (measured, since it wraps to two rows on
// phones) and of the one-line hint at the bottom.
const HINT_SPACE = 52
const hud = useTemplateRef<HTMLElement>('hud')
const bowlInsets = ref({ top: 0, bottom: HINT_SPACE })
let hudObserver: ResizeObserver | null = null

const challengeVerdict = computed(() => {
  const c = game.challenge
  const t = game.finalTime
  if (c === null || t === null) return ''
  if (t < c) return `贏過朋友的 ${formatTime(c)}`
  if (t === c) return `和朋友一樣 ${formatTime(c)}，平手`
  return `朋友只花了 ${formatTime(c)}`
})

/** Share of every finish so far that this run, and the best run, beat. */
const beaten = computed(() => game.standing?.beaten ?? null)
const bestBeaten = computed(() => game.standing?.bestBeaten ?? null)

/** Finishes counted so far, while still too few to rank against. */
const tooFew = computed(() => {
  if (!game.standing || beaten.value !== null) return null
  return game.standing.total
})

const resultNote = computed(() => {
  const best = game.bestTime
  let bestText = ''
  if (best !== null) {
    bestText = `最佳 ${formatTime(best)}`
    if (bestBeaten.value !== null && best !== game.finalTime) {
      bestText += `（贏過 ${formatShare(bestBeaten.value)}）`
    }
  }
  return [challengeVerdict.value, bestText].filter(Boolean).join(' · ')
})

/** null = closed; 'invite' shares the bowl, 'result' shares the finished score. */
const sharing = ref<null | 'invite' | 'result'>(null)
const shareResult = computed(() =>
  sharing.value === 'result' && game.finalTime !== null
    ? { ms: game.finalTime, time: formatTime(game.finalTime), beaten: beaten.value }
    : undefined,
)

/**
 * Testing aid, shown only when the page is served from this machine (both
 * `pnpm dev` and `pnpm dev:worker`): finishes the bowl at once with a random
 * time, going through the real finish, so the API and result card can be
 * checked without playing.
 */
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname)

function skipToFinish() {
  if (game.isFinished) game.newBowl()
  game.startedAt = performance.now() - 12_000 - Math.random() * 80_000
  game.finish()
}

function onKey(e: KeyboardEvent) {
  if (sharing.value) return
  if (e.key === 'r' || e.key === 'R') game.newBowl()
  if (e.key === 'm' || e.key === 'M') game.muted = !game.muted
  if (e.key === 'd' || e.key === 'D') toggleTheme()
}

onMounted(() => {
  const tick = () => {
    now.value = performance.now()
    frame = requestAnimationFrame(tick)
  }
  tick()
  window.addEventListener('keydown', onKey)
  const el = hud.value
  if (el) {
    hudObserver = new ResizeObserver(() => {
      bowlInsets.value = { top: el.offsetTop + el.offsetHeight, bottom: HINT_SPACE }
    })
    hudObserver.observe(el)
  }
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  window.removeEventListener('keydown', onKey)
  hudObserver?.disconnect()
})
</script>

<template>
  <main class="game">
    <SoupBowl ref="bowl" class="bowl" :insets="bowlInsets" />

    <header ref="hud" class="hud">
      <h1 class="wordmark">Blobble</h1>

      <dl class="stats">
        <div>
          <dt>油花</dt>
          <dd>{{ game.blobCount }}</dd>
        </div>
        <div>
          <dt>時間</dt>
          <dd>{{ elapsedText }}</dd>
        </div>
      </dl>

      <nav class="actions">
        <button
          v-if="isLocal"
          class="skip"
          title="測試用：直接以隨機時間完成"
          @click="skipToFinish"
        >
          跳過
        </button>
        <button
          class="icon"
          :aria-label="game.muted ? '開啟音效' : '關閉音效'"
          :title="game.muted ? '開啟音效 (M)' : '關閉音效 (M)'"
          @click="game.muted = !game.muted"
        >
          <AppIcon :name="game.muted ? 'muted' : 'sound'" />
        </button>
        <button
          class="icon"
          :aria-label="theme === 'dark' ? '切換淺色' : '切換深色'"
          :title="theme === 'dark' ? '切換淺色 (D)' : '切換深色 (D)'"
          @click="toggleTheme"
        >
          <AppIcon :name="theme === 'dark' ? 'sun' : 'moon'" />
        </button>
        <button class="icon" aria-label="分享" title="分享這碗" @click="sharing = 'invite'">
          <AppIcon name="share" />
        </button>
        <button class="icon" aria-label="新的一碗" title="新的一碗 (R)" @click="game.newBowl()">
          <AppIcon name="refresh" />
        </button>
      </nav>
    </header>

    <Transition name="fade">
      <p v-if="!game.isStarted && !sharing" class="hint">
        <template v-if="game.challenge"
          >朋友花了 {{ formatTime(game.challenge) }}，換你試試</template
        >
        <template v-else>用筷子把油花連起來</template>
      </p>
    </Transition>

    <Transition name="rise">
      <section v-if="game.isFinished && !sharing" class="result" aria-live="polite">
        <h2>完成</h2>
        <p class="score">
          <span class="num">{{ elapsedText }}</span>
        </p>
        <template
          v-if="beaten !== null && game.standing?.bins.length && game.finalTime !== null"
        >
          <p class="standing">贏過 {{ formatShare(beaten) }} 的對局</p>
          <TimeHistogram :bins="game.standing.bins" :mark="game.finalTime" />
        </template>
        <p v-else-if="tooFew !== null" class="standing">
          目前共 {{ tooFew }} 局，滿 {{ MIN_SAMPLE }} 局後顯示排名
        </p>
        <p v-if="resultNote" class="note">{{ resultNote }}</p>
        <div class="result-actions">
          <button class="text-btn" @click="sharing = 'result'">分享</button>
          <button class="solid-btn" @click="game.newBowl()">再來一碗</button>
        </div>
      </section>
    </Transition>

    <Transition name="fade">
      <SharePanel
        v-if="sharing"
        :seed="game.seed"
        :result="shareResult"
        :capture="captureBowl"
        @close="sharing = null"
      />
    </Transition>
  </main>
</template>

<style scoped>
.game {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: var(--bg);
}

.bowl {
  position: absolute;
  inset: 0;
}

.hud {
  position: absolute;
  inset: 0 0 auto;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  padding: max(20px, env(safe-area-inset-top)) 24px 0;
  pointer-events: none;
}

.hud > * {
  pointer-events: auto;
}

.wordmark {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.stats {
  display: flex;
  gap: 28px;
  margin: 0;
}

.stats div {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.stats dt {
  font-size: 12px;
  color: var(--ink-3);
}

.stats dd {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.actions {
  display: flex;
  justify-self: end;
  gap: 4px;
}

.icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  color: var(--ink-2);
  cursor: pointer;
  transition:
    color 0.2s,
    background 0.2s;
}

.skip {
  height: 28px;
  margin: auto 4px auto 0;
  padding: 0 10px;
  border: 1px dashed var(--ink-3);
  border-radius: 999px;
  background: none;
  font-size: 12px;
  color: var(--ink-2);
  cursor: pointer;
}

.skip:hover {
  color: var(--ink);
}

.icon:hover {
  color: var(--ink);
  background: var(--line);
}

.hint {
  position: absolute;
  left: 50%;
  bottom: max(28px, env(safe-area-inset-bottom));
  margin: 0;
  transform: translateX(-50%);
  font-size: 13px;
  white-space: nowrap;
  color: var(--ink-3);
  pointer-events: none;
}

.result {
  position: absolute;
  left: 50%;
  bottom: max(24px, env(safe-area-inset-bottom));
  width: min(300px, calc(100% - 32px));
  padding: 22px 22px 16px;
  transform: translateX(-50%);
  border-radius: 16px;
  background: var(--surface);
  box-shadow: 0 10px 40px var(--shadow);
  text-align: center;
}

.result h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-3);
}

.score {
  margin: 8px 0 0;
  font-size: 15px;
  color: var(--ink-2);
}

.num {
  font-size: 36px;
  font-weight: 600;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.standing {
  margin: 4px 0 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-2);
}

.note {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--ink-3);
}

.result-actions {
  display: flex;
  justify-content: center;
  gap: 8px;
  margin-top: 18px;
}

.text-btn,
.solid-btn {
  height: 40px;
  padding: 0 20px;
  border: none;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: opacity 0.2s;
}

.text-btn {
  background: none;
  color: var(--ink-2);
}

.text-btn:hover {
  color: var(--ink);
}

.solid-btn {
  background: var(--ink);
  color: var(--surface);
}

.solid-btn:hover {
  opacity: 0.85;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s var(--ease);
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.rise-enter-active,
.rise-leave-active {
  transition:
    opacity 0.4s var(--ease),
    transform 0.4s var(--ease);
}

.rise-enter-from,
.rise-leave-to {
  opacity: 0;
  transform: translate(-50%, 16px);
}

@media (max-width: 640px) {
  .hud {
    grid-template-columns: 1fr auto;
    row-gap: 10px;
    padding-inline: 16px;
  }
  .stats {
    grid-column: 1 / -1;
    grid-row: 2;
    justify-self: center;
    gap: 22px;
  }
}
</style>
