<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { useTheme } from '@/composables/theme'
import { SoupAudio } from '@/game/audio'
import { SoupRenderer } from '@/game/renderer'
import { GRIP, STICK_DIR } from '@/game/shaders'
import { STEP, Soup, type SoupEvent, type Tip } from '@/game/soup'
import { useGameStore } from '@/stores/game'

const MAX_FRAME = 0.05

const props = withDefaults(
  defineProps<{
    /** Space (CSS pixels) kept free of the bowl at the top and bottom of the screen. */
    insets?: { top: number; bottom: number }
  }>(),
  { insets: () => ({ top: 0, bottom: 0 }) },
)

const game = useGameStore()
const canvasRef = useTemplateRef<HTMLCanvasElement>('canvas')

const audio = new SoupAudio()
audio.muted = game.muted

let renderer: SoupRenderer | null = null
let soup = new Soup({ seed: game.seed })
let resizeObserver: ResizeObserver | null = null
let frameId = 0
let lastFrame = 0
let accumulator = 0
let clock = 0
let lastTrailRipple = 0
let wasComplete = false

// Chopstick tip under the pointer's hand, in bowl units.
const pointer = { x: 0, y: 0, down: false, visible: false, id: -1 }
// Tip position as seen by the simulation, smoothed over frames.
const tip: Tip = { x: 0, y: 0, vx: 0, vy: 0, down: false }
let tipDownAnim = 0

function pourNewBowl() {
  soup = new Soup({ seed: game.seed })
  renderer?.clearRipples()
  wasComplete = false
  game.blobCount = soup.dropCount
}

function handleEvents(events: SoupEvent[]) {
  for (const e of events) {
    if (e.type === 'merge') {
      audio.plop(e.r)
      renderer?.addRipple(e.x, e.y, clock, 0.5 + e.r * 2)
      navigator.vibrate?.(8)
    } else {
      audio.split()
      renderer?.addRipple(e.x, e.y, clock, 0.4)
    }
  }
}

function frame(now: number) {
  frameId = requestAnimationFrame(frame)
  if (!renderer) return

  const dt = lastFrame ? Math.min(MAX_FRAME, (now - lastFrame) / 1000) : STEP
  lastFrame = now
  clock += dt

  // The tip only touches the soup when pressed inside the bowl.
  const inSoup = Math.hypot(pointer.x, pointer.y) < 1.02
  const dipped = pointer.down && inSoup
  tipDownAnim += ((dipped ? 1 : 0) - tipDownAnim) * Math.min(1, dt * 18)

  const fromX = tip.x
  const fromY = tip.y
  const rawVx = (pointer.x - fromX) / dt
  const rawVy = (pointer.y - fromY) / dt
  tip.vx += (rawVx - tip.vx) * 0.6
  tip.vy += (rawVy - tip.vy) * 0.6

  // Fixed-step simulation; sweep the tip across substeps so fast strokes don't skip blobs.
  accumulator += dt
  const steps = Math.floor(accumulator / STEP)
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    tip.x = fromX + (pointer.x - fromX) * t
    tip.y = fromY + (pointer.y - fromY) * t
    tip.down = dipped
    handleEvents(soup.step(tip))
  }
  accumulator -= steps * STEP
  tip.x = pointer.x
  tip.y = pointer.y

  const speed = Math.hypot(tip.vx, tip.vy)
  if (dipped && speed > 0.5 && clock - lastTrailRipple > 0.09) {
    renderer.addRipple(tip.x, tip.y, clock, Math.min(1, speed * 0.25))
    lastTrailRipple = clock
  }

  const active = soup.dropCount
  if (game.blobCount !== active) game.blobCount = active
  if (soup.isComplete && !wasComplete) {
    wasComplete = true
    if (game.isStarted) {
      game.finish()
      audio.win()
      const { x, y, count } = soup.oil
      let cx = 0
      let cy = 0
      for (let i = 0; i < count; i++) {
        cx += x[i]!
        cy += y[i]!
      }
      renderer.addRipple(cx / count, cy / count, clock, 1.5)
    }
  } else if (!soup.isComplete) {
    wasComplete = false
  }

  draw(pointer.visible)
}

// The frame loop picks up a theme change on the next frame.
const { theme } = useTheme()
const applyTheme = () => {
  if (renderer) renderer.dark = theme.value === 'dark' ? 1 : 0
}
watch(theme, applyTheme)

function draw(showTip: boolean) {
  renderer?.render(
    soup.oil.x,
    soup.oil.y,
    soup.oil.film,
    soup.oil.count,
    { x: tip.x, y: tip.y, down: tipDownAnim, visible: showTip },
    clock,
  )
}

/** Snapshot of the bowl (without the chopsticks), in the page theme, for share images. */
function capture() {
  if (!renderer) return null
  draw(false)
  return renderer.captureBowl()
}

defineExpose({ capture })

function updatePointer(e: PointerEvent) {
  if (!renderer || !canvasRef.value) return
  const rect = canvasRef.value.getBoundingClientRect()
  // The pointer holds the hand; the tip reaches GRIP ahead of it, so a finger
  // on a phone never hides the oil being dragged.
  const hand = renderer.toBowl(e.clientX - rect.left, e.clientY - rect.top)
  pointer.x = hand.x - STICK_DIR.x * GRIP
  pointer.y = hand.y - STICK_DIR.y * GRIP
}

/**
 * Browsers only let audio start from a click, a key or a finger lifting off
 * the screen (a touch going down doesn't count), so the first stroke on a
 * phone can't start it. Try again on each of those, anywhere on the page,
 * until it runs.
 */
const AUDIO_GESTURES = ['pointerup', 'touchend', 'keydown'] as const
function unlockAudio() {
  if (audio.unlock()) {
    for (const type of AUDIO_GESTURES) window.removeEventListener(type, unlockAudio, true)
  }
}

function onPointerDown(e: PointerEvent) {
  if (pointer.down) return
  audio.unlock()
  updatePointer(e)
  pointer.down = true
  pointer.visible = true
  pointer.id = e.pointerId
  canvasRef.value?.setPointerCapture(e.pointerId)
  // Jump the tip to the touch point so a fresh touch doesn't register as a fast stroke.
  if (e.pointerType === 'touch') {
    tip.x = pointer.x
    tip.y = pointer.y
    tip.vx = tip.vy = 0
  }
  if (Math.hypot(pointer.x, pointer.y) < 1.02) game.start()
}

function onPointerMove(e: PointerEvent) {
  if (pointer.down && e.pointerId !== pointer.id) return
  updatePointer(e)
  pointer.visible = true
}

function onPointerUp(e: PointerEvent) {
  if (e.pointerId !== pointer.id) return
  pointer.down = false
  pointer.id = -1
  if (e.pointerType === 'touch') pointer.visible = false
}

function onPointerLeave(e: PointerEvent) {
  if (!pointer.down && e.pointerType !== 'touch') pointer.visible = false
}

onMounted(() => {
  const canvas = canvasRef.value
  if (!canvas) return
  renderer = new SoupRenderer(canvas)
  applyTheme()
  const resize = () =>
    renderer?.resize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio, props.insets)
  resize()
  watch(() => props.insets, resize)
  resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  game.blobCount = soup.dropCount
  frameId = requestAnimationFrame(frame)
  for (const type of AUDIO_GESTURES) window.addEventListener(type, unlockAudio, true)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frameId)
  resizeObserver?.disconnect()
  renderer?.dispose()
  for (const type of AUDIO_GESTURES) window.removeEventListener(type, unlockAudio, true)
  audio.dispose()
})

watch(() => game.seed, pourNewBowl)
watch(
  () => game.muted,
  (m) => (audio.muted = m),
)
</script>

<template>
  <canvas
    ref="canvas"
    class="soup"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @pointerleave="onPointerLeave"
  />
</template>

<style scoped>
.soup {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  cursor: none;
}
</style>
