<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { siFacebook, siInstagram, siLine, siThreads, siX } from 'simple-icons'
import AppIcon from '@/components/AppIcon.vue'
import { useTheme } from '@/composables/theme'
import {
  SHARE_TARGETS,
  bowlLink,
  composeCard,
  shareMessage,
  type ShareResult,
} from '@/game/share'

const props = defineProps<{
  seed: number
  result?: ShareResult
  capture: () => HTMLCanvasElement | null
}>()
const emit = defineEmits<{ close: [] }>()
const { theme } = useTheme()

const link = computed(() => bowlLink(props.seed, props.result))
const text = computed(() => shareMessage(props.result))

const imageFile = ref<File | null>(null)
const previewUrl = ref('')
/** The same card in 9:16, for Instagram stories. */
const storyFile = ref<File | null>(null)
const notice = ref('')
const canShare = typeof navigator.share === 'function'
const canShareFiles = ref(false)
let noticeTimer = 0

function flash(message: string) {
  notice.value = message
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => (notice.value = ''), 2200)
}

onMounted(async () => {
  window.addEventListener('keydown', onKey)
  const bowl = props.capture()
  if (!bowl) return
  const blob = await composeCard(bowl, link.value, props.result, theme.value)
  imageFile.value = new File([blob], 'blobble.png', { type: 'image/png' })
  previewUrl.value = URL.createObjectURL(blob)
  canShareFiles.value = !!navigator.canShare?.({ files: [imageFile.value] })
  const story = await composeCard(bowl, link.value, props.result, theme.value, 'story')
  storyFile.value = new File([story], 'blobble-story.png', { type: 'image/png' })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  clearTimeout(noticeTimer)
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
})

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}

/** Cancelling the system share sheet rejects; that is not an error worth reporting. */
async function systemShare(data: ShareData) {
  try {
    await navigator.share(data)
    return true
  } catch (err) {
    return err instanceof DOMException && err.name === 'AbortError'
  }
}

async function shareAnywhere() {
  const withImage = canShareFiles.value && imageFile.value
  const ok = await systemShare(
    withImage
      ? { files: [imageFile.value!], text: `${text.value}\n${link.value}` }
      : { text: text.value, url: link.value },
  )
  if (!ok) flash('無法開啟系統分享，請改用下方的方式')
}

function openTarget(id: string) {
  const target = SHARE_TARGETS.find((t) => t.id === id)
  if (target) window.open(target.url(text.value, link.value), '_blank', 'noopener,noreferrer')
}

function saveFile(file: File) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function download() {
  if (imageFile.value) saveFile(imageFile.value)
}

// Instagram has no way for a web page to post to a story directly: hand the
// 9:16 card to the system share sheet, where Instagram offers Stories, or save it.
async function shareInstagram() {
  const file = storyFile.value
  if (!file) return
  if (canShareFiles.value) {
    flash('選擇 Instagram，再選「限時動態」')
    if (await systemShare({ files: [file] })) return
  }
  saveFile(file)
  flash('限時動態圖片已下載，打開 Instagram 發佈')
}

const copied = ref(false)

async function copyLink() {
  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1800)
  } catch {
    flash('無法存取剪貼簿，請手動複製上方連結')
  }
}

const LINKS = [
  { id: 'line', label: 'LINE', path: siLine.path, bg: '#06c755' },
  { id: 'threads', label: 'Threads', path: siThreads.path, bg: '#000' },
  { id: 'facebook', label: 'Facebook', path: siFacebook.path, bg: '#0866ff' },
  { id: 'x', label: 'X', path: siX.path, bg: '#000' },
] as const
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="share-title">
      <header class="head">
        <h2 id="share-title">{{ result ? '分享成績' : '分享這碗' }}</h2>
        <button class="close" aria-label="關閉" @click="emit('close')">
          <AppIcon name="close" :size="18" />
        </button>
      </header>

      <figure class="preview">
        <img v-if="previewUrl" :src="previewUrl" alt="分享圖片預覽" />
      </figure>

      <ul class="apps">
        <li v-for="app in LINKS.slice(0, 1)" :key="app.id">
          <button @click="openTarget(app.id)">
            <span class="badge brand" :style="{ background: app.bg }">
              <svg viewBox="0 0 24 24"><path :d="app.path" /></svg>
            </span>
            {{ app.label }}
          </button>
        </li>
        <li>
          <button :disabled="!storyFile" @click="shareInstagram">
            <span class="badge brand instagram">
              <svg viewBox="0 0 24 24"><path :d="siInstagram.path" /></svg>
            </span>
            Instagram
          </button>
        </li>
        <li v-for="app in LINKS.slice(1)" :key="app.id">
          <button @click="openTarget(app.id)">
            <span class="badge brand" :style="{ background: app.bg }">
              <svg viewBox="0 0 24 24"><path :d="app.path" /></svg>
            </span>
            {{ app.label }}
          </button>
        </li>
        <li>
          <button @click="copyLink">
            <span class="badge"><AppIcon name="link" :size="22" /></span>
            {{ copied ? '已複製' : '複製連結' }}
          </button>
        </li>
        <li>
          <button :disabled="!previewUrl" @click="download">
            <span class="badge"><AppIcon name="download" :size="22" /></span>
            下載圖片
          </button>
        </li>
        <li v-if="canShare">
          <button @click="shareAnywhere">
            <span class="badge"><AppIcon name="more" :size="22" /></span>
            更多
          </button>
        </li>
      </ul>

      <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    </section>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 10;
  display: grid;
  place-items: center;
  padding: 16px;
  background: var(--scrim);
}

.sheet {
  width: min(320px, 100%);
  max-height: 100%;
  overflow-y: auto;
  padding: 18px 20px 10px;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: 0 20px 60px var(--shadow);
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.close {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  margin-right: -8px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  color: var(--ink-3);
  cursor: pointer;
}

.close:hover {
  color: var(--ink);
}

.preview {
  aspect-ratio: 4 / 5;
  width: 44%;
  margin: 14px auto 10px;
  overflow: hidden;
  border-radius: 8px;
  background: var(--bg);
}

.preview img {
  display: block;
  width: 100%;
  height: 100%;
}

.apps {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px 4px;
  margin: 6px 0 10px;
  padding: 0;
  list-style: none;
}

.apps button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 0;
  border: none;
  background: none;
  font-size: 11px;
  color: var(--ink-2);
  white-space: nowrap;
  cursor: pointer;
}

.badge {
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  border-radius: 50%;
  background: var(--bg);
  color: var(--ink);
  transition: transform 0.2s var(--ease);
}

.badge.brand {
  color: #fff;
}

.badge.brand svg {
  width: 24px;
  height: 24px;
  fill: currentColor;
}

.badge.instagram {
  background: radial-gradient(circle at 30% 107%, #fdf497 0%, #fd5949 45%, #d6249f 60%, #285aeb 90%);
}

.apps button:hover:not(:disabled) .badge {
  transform: translateY(-2px);
}

.apps button:disabled {
  opacity: 0.4;
  cursor: default;
}

.notice {
  margin: 4px 0 8px;
  font-size: 12px;
  color: var(--ink-2);
}
</style>
