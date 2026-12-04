export interface ShareResult {
  /** Whole seconds. */
  seconds: number
  /** The same time as m:ss. */
  time: string
}

/** Link that opens this exact bowl; with a result it also carries the score to beat. */
export function bowlLink(seed: number, result?: ShareResult) {
  const url = new URL(import.meta.env.BASE_URL, location.origin)
  url.searchParams.set('bowl', seed.toString(36))
  if (result) url.searchParams.set('t', String(result.seconds))
  return url.toString()
}

export function shareMessage(result?: ShareResult) {
  return result
    ? `我 ${result.time} 就把整碗油花合成一大顆 🍜 同一碗給你，敢來挑戰嗎？`
    : '這碗湯的油花，你能多快全部連成一顆？🍜 來挑戰看看'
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
    url: (t, l) =>
      `https://social-plugins.line.me/lineit/share?url=${enc(l)}&text=${enc(t)}`,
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

export type CardFormat = 'post' | 'story'

/**
 * Where things sit on each card. A post is 4:5 (Instagram feed, LINE…); a
 * story is 9:16 and keeps clear of the bars Instagram draws at the top and
 * bottom of a story.
 */
const LAYOUT = {
  post: { height: 1350, text: 0, bowlSize: 760, bowlTop: 470, footer: 1296 },
  story: { height: 1920, text: 300, bowlSize: 860, bowlTop: 780, footer: 1720 },
} as const

/**
 * Draws a 1080-wide card: the challenge on top, the bowl below it and where to
 * play at the bottom, in the light or dark theme (the bowl should be captured
 * in the same theme).
 */
export function composeCard(
  bowl: HTMLCanvasElement,
  link: string,
  result?: ShareResult,
  theme: CardTheme = 'light',
  format: CardFormat = 'post',
) {
  const { bg: BG, ink: INK, soft: INK_SOFT } = PALETTE[theme]
  const L = LAYOUT[format]
  const W = 1080
  const H = L.height
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = BG
  ctx.fillRect(0, 0, W, H)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const t = L.text
  if (result) {
    ctx.fillStyle = INK_SOFT
    ctx.font = `500 38px ${FONT}`
    ctx.fillText('我的成績', W / 2, t + 150)
    ctx.fillStyle = INK
    ctx.font = `700 190px ${FONT}`
    ctx.fillText(result.time, W / 2, t + 330)
    ctx.font = `500 46px ${FONT}`
    ctx.fillText('同一碗，你能更快嗎？', W / 2, t + 410)
  } else {
    ctx.fillStyle = INK
    ctx.font = `700 84px ${FONT}`
    ctx.fillText('你能多快把油花', W / 2, t + 200)
    ctx.fillText('連成一顆？', W / 2, t + 300)
    ctx.fillStyle = INK_SOFT
    ctx.font = `400 38px ${FONT}`
    ctx.fillText('用筷子把湯上的油花合成一大顆', W / 2, t + 380)
  }

  // The bowl with its soft shadow, cropped to a circle so no square edge shows.
  const size = L.bowlSize
  const top = L.bowlTop
  ctx.save()
  ctx.beginPath()
  ctx.arc(W / 2, top + size / 2, size * 0.5, 0, Math.PI * 2)
  ctx.clip()
  ctx.drawImage(bowl, (W - size) / 2, top, size, size)
  ctx.restore()

  // Footer: the name, then where to play.
  const name = 'Blobble'
  const host = `  ·  ${new URL(link).host}`
  ctx.font = `700 34px ${FONT}`
  const nameW = ctx.measureText(name).width
  ctx.font = `400 30px ${FONT}`
  const hostW = ctx.measureText(host).width
  const x = (W - nameW - hostW) / 2
  const y = L.footer
  ctx.textAlign = 'left'
  ctx.fillStyle = INK
  ctx.font = `700 34px ${FONT}`
  ctx.fillText(name, x, y)
  ctx.fillStyle = INK_SOFT
  ctx.font = `400 30px ${FONT}`
  ctx.fillText(host, x + nameW, y)

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'),
  )
}
