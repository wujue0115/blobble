import { describe, expect, it } from 'vitest'
import { SHARE_TARGETS, bowlLink, shareMessage } from '../share'
import { formatTime, parseLinkTime, parseSeed } from '@/stores/game'

describe('bowl links', () => {
  it('round-trips a seed through the link', () => {
    for (const seed of [0, 1, 123456, 2 ** 31 - 1]) {
      const url = new URL(bowlLink(seed))
      expect(parseSeed(url.searchParams.get('bowl'))).toBe(seed)
      expect(url.searchParams.has('t')).toBe(false)
    }
  })

  it('carries the time to beat when sharing a result', () => {
    const url = new URL(bowlLink(42, { ms: 31482, time: '0:31.482' }))
    expect(url.searchParams.get('t')).toBe('31.482')
    expect(parseLinkTime(url.searchParams.get('t'))).toBe(31482)
  })

  it('rejects malformed or out-of-range seeds', () => {
    for (const bad of [null, '', 'ABC', 'a-b', '12345678', 'zzzzzzz', '<x>']) {
      expect(parseSeed(bad)).toBeNull()
    }
  })
})

describe('share targets', () => {
  it('encode the message and link into each target', () => {
    const link = bowlLink(42, { ms: 31482, time: '0:31.482' })
    const text = shareMessage({ ms: 31482, time: '0:31.482' })
    for (const target of SHARE_TARGETS) {
      const url = new URL(target.url(text, link))
      expect(url.protocol).toBe('https:')
      expect(decodeURIComponent(url.search)).toContain(link)
    }
  })
})

describe('share message', () => {
  it('mentions the share of finishes beaten when known', () => {
    expect(shareMessage({ ms: 31482, time: '0:31.482', beaten: 0.874 })).toContain('贏過 87% 的對局')
    expect(shareMessage({ ms: 31482, time: '0:31.482', beaten: null })).not.toContain('贏過')
  })
})

describe('times', () => {
  it('formats milliseconds as m:ss.mmm', () => {
    expect(formatTime(31482)).toBe('0:31.482')
    expect(formatTime(65007.9)).toBe('1:05.007')
  })

  it('reads old whole-second links and new ones with decimals', () => {
    expect(parseLinkTime('31')).toBe(31000)
    expect(parseLinkTime('31.5')).toBe(31500)
    for (const bad of [null, '', '0', '-3', 'abc', '1.2345', '1e3']) {
      expect(parseLinkTime(bad)).toBeNull()
    }
  })
})
