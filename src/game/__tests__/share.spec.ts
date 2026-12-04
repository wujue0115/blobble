import { describe, expect, it } from 'vitest'
import { SHARE_TARGETS, bowlLink, shareMessage } from '../share'
import { parseSeed } from '@/stores/game'

describe('bowl links', () => {
  it('round-trips a seed through the link', () => {
    for (const seed of [0, 1, 123456, 2 ** 31 - 1]) {
      const url = new URL(bowlLink(seed))
      expect(parseSeed(url.searchParams.get('bowl'))).toBe(seed)
      expect(url.searchParams.has('t')).toBe(false)
    }
  })

  it('carries the time to beat when sharing a result', () => {
    const url = new URL(bowlLink(42, { seconds: 31, time: '0:31' }))
    expect(url.searchParams.get('t')).toBe('31')
  })

  it('rejects malformed or out-of-range seeds', () => {
    for (const bad of [null, '', 'ABC', 'a-b', '12345678', 'zzzzzzz', '<x>']) {
      expect(parseSeed(bad)).toBeNull()
    }
  })
})

describe('share targets', () => {
  it('encode the message and link into each target', () => {
    const link = bowlLink(42, { seconds: 31, time: '0:31' })
    const text = shareMessage({ seconds: 31, time: '0:31' })
    for (const target of SHARE_TARGETS) {
      const url = new URL(target.url(text, link))
      expect(url.protocol).toBe('https:')
      expect(decodeURIComponent(url.search)).toContain(link)
    }
  })
})

describe('share message', () => {
  it('mentions the share of finishes beaten when known', () => {
    expect(shareMessage({ seconds: 31, time: '0:31', beaten: 0.874 })).toContain('贏過 87% 的對局')
    expect(shareMessage({ seconds: 31, time: '0:31', beaten: null })).not.toContain('贏過')
  })
})
