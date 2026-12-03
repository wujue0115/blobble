import { ref, watchEffect } from 'vue'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'blobble:theme'
const BG: Record<Theme, string> = { light: '#efeae2', dark: '#181715' }

const systemDark = matchMedia('(prefers-color-scheme: dark)')

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

/** The player's own choice, if they have toggled; otherwise the system setting. */
const chosen = ref<Theme | null>(storedTheme())
const system = ref<Theme>(systemDark.matches ? 'dark' : 'light')
systemDark.addEventListener('change', (e) => (system.value = e.matches ? 'dark' : 'light'))

const theme = ref<Theme>(chosen.value ?? system.value)

watchEffect(() => {
  theme.value = chosen.value ?? system.value
  const root = document.documentElement
  root.dataset.theme = theme.value
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BG[theme.value])
})

function toggleTheme() {
  chosen.value = theme.value === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem(STORAGE_KEY, chosen.value)
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
}

export function useTheme() {
  return { theme, toggleTheme }
}
