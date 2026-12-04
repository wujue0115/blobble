import { formatShare } from './standing'

export interface ShareResult {
  /** Whole milliseconds. */
  ms: number
  /** The same time as m:ss.mmm. */
  time: string
  /** Share of all finishes (0–1) this time beat, when known. */
  beaten?: number | null
}

/** Link that opens this exact bowl; with a result it also carries the score to beat. */
export function bowlLink(seed: number, result?: ShareResult) {
  const url = new URL(import.meta.env.BASE_URL, location.origin)
  url.searchParams.set('bowl', seed.toString(36))
  if (result) url.searchParams.set('t', String(result.ms / 1000))
  return url.toString()
}

export function shareMessage(result?: ShareResult) {
  if (!result) return '這碗湯的油花，你能多快全部連成一顆？🍜 來挑戰看看'
  const beat = result.beaten != null ? `，贏過 ${formatShare(result.beaten)} 的對局` : ''
  return `我 ${result.time} 就把整碗油花合成一大顆${beat} 🍜 同一碗給你，敢來挑戰嗎？`
}

export interface ShareTarget {
  id: string
  label: string
  /** Builds the page that posts the link. */
  url: (text: string, link: string) => string
}

const enc = encodeURIComponent

export const SHARE_TARGETS: ShareTarget[] = [
  {
    id: 'line',
    label: 'LINE',
    url: (t, l) => `https://social-plugins.line.me/lineit/share?url=${enc(l)}&text=${enc(t)}`,
  },
  {
    id: 'threads',
    label: 'Threads',
    url: (t, l) => `https://www.threads.net/intent/post?text=${enc(`${t}\n${l}`)}`,
  },
  {
    id: 'facebook',
    label: 'Facebook',
    url: (_t, l) => `https://www.facebook.com/sharer/sharer.php?u=${enc(l)}`,
  },
  {
    id: 'x',
    label: 'X',
    url: (t, l) => `https://x.com/intent/post?text=${enc(t)}&url=${enc(l)}`,
  },
]

const FONT = `-apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif`
/** Card colours per theme, matching the page (--bg, --ink). */
const PALETTE = {
  light: { bg: '#efeae2', ink: '#1f1c19', soft: 'rgb(31 28 25 / 0.45)' },
  dark: { bg: '#181715', ink: '#f1ece4', soft: 'rgb(241 236 228 / 0.5)' },
} as const

export type CardTheme = keyof typeof PALETTE

/**
 * Draws a 1080×1920 card (9:16, an Instagram story; also fits a phone
 * screen): the challenge on top, the bowl below it and where to play at the
 * bottom, all kept clear of the bars Instagram draws over a story's top and
 * bottom, in the light or dark theme (the bowl should be captured in the
 * same theme).
 */
export function composeCard(
  bowl: HTMLCanvasElement,
  link: string,
  result?: ShareResult,
  theme: CardTheme = 'light',
) {
  const { bg: BG, ink: INK, soft: INK_SOFT } = PALETTE[theme]
  const W = 1080
  const H = 1920
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = BG
  ctx.fillRect(0, 0, W, H)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  if (result) {
    if (result.beaten != null) {
      ctx.fillStyle = INK_SOFT
      ctx.font = `500 44px ${FONT}`
      ctx.fillText(`贏過 ${formatShare(result.beaten)} 的對局`, W / 2, 380)
    }
    // m:ss large, the milliseconds after it smaller, centred together.
    const dot = result.time.indexOf('.')
    const whole = dot < 0 ? result.time : result.time.slice(0, dot)
    const frac = dot < 0 ? '' : result.time.slice(dot)
    const bigFont = `700 200px ${FONT}`
    const smallFont = `600 96px ${FONT}`
    ctx.font = bigFont
    const wholeW = ctx.measureText(whole).width
    ctx.font = smallFont
    const fracW = ctx.measureText(frac).width
    const x = (W - wholeW - fracW) / 2
    ctx.textAlign = 'left'
    ctx.fillStyle = INK
    ctx.font = bigFont
    ctx.fillText(whole, x, 600)
    ctx.font = smallFont
    ctx.fillText(frac, x + wholeW, 600)
    ctx.textAlign = 'center'
    ctx.font = `500 52px ${FONT}`
    ctx.fillText('同一碗，你能更快嗎？', W / 2, 710)
  } else {
    ctx.fillStyle = INK
    ctx.font = `700 92px ${FONT}`
    ctx.fillText('你能多快把油花', W / 2, 460)
    ctx.fillText('連成一顆？', W / 2, 580)
    ctx.fillStyle = INK_SOFT
    ctx.font = `400 42px ${FONT}`
    ctx.fillText('用筷子把湯上的油花合成一大顆', W / 2, 680)
  }

  // The bowl with its soft shadow, cropped to a circle so no square edge shows.
  const size = 860
  const top = 800
  ctx.save()
  ctx.beginPath()
  ctx.arc(W / 2, top + size / 2, size * 0.5, 0, Math.PI * 2)
  ctx.clip()
  ctx.drawImage(bowl, (W - size) / 2, top, size, size)
  ctx.restore()

  // Footer: the name, then where to play.
  const name = 'Blobble'
  const host = `  ·  ${new URL(link).host}`
  ctx.font = `700 40px ${FONT}`
  const nameW = ctx.measureText(name).width
  ctx.font = `400 34px ${FONT}`
  const hostW = ctx.measureText(host).width
  const x = (W - nameW - hostW) / 2
  const y = 1730
  ctx.textAlign = 'left'
  ctx.fillStyle = INK
  ctx.font = `700 40px ${FONT}`
  ctx.fillText(name, x, y)
  ctx.fillStyle = INK_SOFT
  ctx.font = `400 34px ${FONT}`
  ctx.fillText(host, x + nameW, y)

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'),
  )
}
