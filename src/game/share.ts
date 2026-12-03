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
    ? `我花了 ${result.time} 就把湯上的油花合成一大顆 🍜 你能更快嗎？`
    : '用筷子把湯上的油花連起來 🍜 來玩玩看這碗！'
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
const BG = '#efeae2'
const INK = '#1f1c19'
const INK_SOFT = 'rgb(31 28 25 / 0.45)'

/**
 * Draws a plain 1080×1350 (4:5, fits an Instagram post or story) card:
 * the bowl, the score and where to play.
 */
export function composeCard(bowl: HTMLCanvasElement, link: string, result?: ShareResult) {
  const W = 1080
  const H = 1350
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = BG
  ctx.fillRect(0, 0, W, H)

  // The bowl with its soft shadow, cropped to a circle so no square edge shows.
  const size = 940
  const top = 90
  ctx.save()
  ctx.beginPath()
  ctx.arc(W / 2, top + size / 2, size * 0.5, 0, Math.PI * 2)
  ctx.clip()
  ctx.drawImage(bowl, (W - size) / 2, top, size, size)
  ctx.restore()

  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = INK
  ctx.font = `600 40px ${FONT}`
  ctx.fillText('Blobble', 80, 104)

  ctx.textAlign = 'center'
  if (result) {
    ctx.font = `600 84px ${FONT}`
    ctx.fillText(result.time, W / 2, 1130)
    ctx.fillStyle = INK_SOFT
    ctx.font = `400 36px ${FONT}`
    ctx.fillText('你能更快嗎？', W / 2, 1196)
  } else {
    ctx.font = `600 64px ${FONT}`
    ctx.fillText('用筷子把油花連起來', W / 2, 1150)
  }

  ctx.fillStyle = INK_SOFT
  ctx.font = `400 28px ${FONT}`
  ctx.fillText(new URL(link).host, W / 2, H - 60)

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'),
  )
}
