import { describe, expect, it } from 'vitest'
import { DEFAULT_FLICK_CO_LAYOUT, assignFlickAction, normalizeFlickLayout } from './flickLayout'

describe('assignFlickAction', () => {
  it('ほかの方向にある役職を置くと、2つの方向の中身が入れ替わる', () => {
    const next = assignFlickAction(DEFAULT_FLICK_CO_LAYOUT, 'n', 'medium')
    expect(next.n).toBe('medium')
    expect(next.e).toBe('seer')
  })

  it('「なし」にしてもほかの方向は変わらない', () => {
    const next = assignFlickAction(DEFAULT_FLICK_CO_LAYOUT, 'nw', null)
    expect(next.nw).toBeNull()
    expect(next.n).toBe('seer')
  })

  it('空いている方向へ移すと、元の方向は空になる', () => {
    const empty = assignFlickAction(DEFAULT_FLICK_CO_LAYOUT, 'nw', null)
    const next = assignFlickAction(empty, 'nw', 'seer')
    expect(next.nw).toBe('seer')
    expect(next.n).toBeNull()
  })
})

describe('normalizeFlickLayout', () => {
  it('足りない方向は初期配置で補い、知らない値は無視する', () => {
    const r = normalizeFlickLayout({ n: 'medium', e: 'xxx', sw: null })
    expect(r.n).toBe('medium')
    expect(r.e).toBe(DEFAULT_FLICK_CO_LAYOUT.e)
    expect(r.sw).toBeNull()
    expect(r.s).toBe(DEFAULT_FLICK_CO_LAYOUT.s)
  })
})
