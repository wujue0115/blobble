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

/** Something stacked on the card: its height, and how to draw it from a top edge. */
interface Block {
  height: number
  draw: (top: number) => void
  /** Space below it, before the next block. */
  gap: number
}

/**
 * Draws a 1080×1920 card (9:16, an Instagram story; also fits a phone
 * screen): the challenge, the bowl and where to play, stacked with even gaps
 * and centred, so it stays clear of the bars Instagram draws over a story's
 * top and bottom, in the light or dark theme (the bowl should be captured in
 * the same theme).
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
  ctx.textBaseline = 'alphabetic'

  /** Runs of text on one line, centred together, measured by their ink. */
  const line = (runs: { text: string; font: string; color: string }[], gap: number): Block => {
    let width = 0
    let ascent = 0
    let descent = 0
    for (const r of runs) {
      ctx.font = r.font
      const m = ctx.measureText(r.text)
      width += m.width
      ascent = Math.max(ascent, m.actualBoundingBoxAscent)
      descent = Math.max(descent, m.actualBoundingBoxDescent)
    }
    return {
      height: ascent + descent,
      gap,
      draw: (top) => {
        ctx.textAlign = 'left'
        let x = (W - width) / 2
        for (const r of runs) {
          ctx.font = r.font
          ctx.fillStyle = r.color
          ctx.fillText(r.text, x, top + ascent)
          x += ctx.measureText(r.text).width
        }
      },
    }
  }
  const text = (t: string, font: string, color: string, gap: number) =>
    line([{ text: t, font, color }], gap)

  const blocks: Block[] = []
  if (result) {
    if (result.beaten != null) {
      blocks.push(
        text(`贏過 ${formatShare(result.beaten)} 的對局`, `500 48px ${FONT}`, INK_SOFT, 70),
      )
    }
    // m:ss large, the milliseconds after it smaller.
    const dot = result.time.indexOf('.')
    blocks.push(
      line(
        [
          {
            text: dot < 0 ? result.time : result.time.slice(0, dot),
            font: `700 220px ${FONT}`,
            color: INK,
          },
          { text: dot < 0 ? '' : result.time.slice(dot), font: `600 106px ${FONT}`, color: INK },
        ],
        80,
      ),
    )
    blocks.push(text('同一碗，你能更快嗎？', `500 58px ${FONT}`, INK, 130))
  } else {
    blocks.push(text('你能多快把油花', `700 100px ${FONT}`, INK, 40))
    blocks.push(text('連成一顆？', `700 100px ${FONT}`, INK, 56))
    blocks.push(text('用筷子把湯上的油花合成一大顆', `400 46px ${FONT}`, INK_SOFT, 130))
  }

  // The bowl with its soft shadow, cropped to a circle so no square edge shows.
  // The capture is 1.2× the rim across; only the rim counts towards the
  // spacing, and the shadow spills into the gaps.
  const size = 990
  const rim = size / 1.2
  blocks.push({
    height: rim,
    gap: 130,
    draw: (top) => {
      const y = top - (size - rim) / 2
      ctx.save()
      ctx.beginPath()
      ctx.arc(W / 2, y + size / 2, size * 0.5, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(bowl, (W - size) / 2, y, size, size)
      ctx.restore()
    },
  })

  // Footer: the name, then where to play.
  blocks.push(
    line(
      [
        { text: 'Blobble', font: `700 44px ${FONT}`, color: INK },
        { text: `  ·  ${new URL(link).host}`, font: `400 38px ${FONT}`, color: INK_SOFT },
      ],
      0,
    ),
  )

  const total = blocks.reduce(
    (sum, b, i) => sum + b.height + (i < blocks.length - 1 ? b.gap : 0),
    0,
  )
  let top = (H - total) / 2
  for (const b of blocks) {
    b.draw(top)
    top += b.height + b.gap
  }

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'),
  )
}
