import { describe, expect, it } from 'vitest'
import { DEFAULT_FLICK_CO_LAYOUT, LEFT_HANDED_FLICK_CO_LAYOUT, assignFlickAction, normalizeFlickLayout } from './flickLayout'

describe('LEFT_HANDED_FLICK_CO_LAYOUT', () => {
  it('右手向けの初期配置の左右を入れ替えたもの（上・下はそのまま）', () => {
    expect(LEFT_HANDED_FLICK_CO_LAYOUT.n).toBe('seer')
    expect(LEFT_HANDED_FLICK_CO_LAYOUT.e).toBe('medium')
    expect(LEFT_HANDED_FLICK_CO_LAYOUT.ne).toBe('bodyguard')
    expect(LEFT_HANDED_FLICK_CO_LAYOUT.sw).toBe('evil')
    expect(LEFT_HANDED_FLICK_CO_LAYOUT.se).toBe('villager')
    expect(LEFT_HANDED_FLICK_CO_LAYOUT.s).toBeNull()
  })
})

describe('assignFlickAction', () => {
  it('ほかの方向にある役職を置くと、2つの方向の中身が入れ替わる', () => {
    const next = assignFlickAction(DEFAULT_FLICK_CO_LAYOUT, 'n', 'medium')
    expect(next.n).toBe('medium')
    expect(next.w).toBe('seer')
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
  it('人狼・狂人を別々に置いた古い配置は、最初の方向を2段の「人狼／狂人」にし、もう一方を空ける', () => {
    const r = normalizeFlickLayout({ nw: 'wolf', n: 'seer', ne: 'madman', w: 'villager', e: 'medium', sw: 'retract', s: 'bodyguard', se: 'erase' })
    expect(r.nw).toBe('evil')
    expect(r.ne).toBeNull()
    expect(r.n).toBe('seer')
  })

  it('補った初期配置と同じものが2か所に並ばない', () => {
    const r = normalizeFlickLayout({ nw: 'evil' })
    expect(r.nw).toBe('evil')
    // 右下（初期配置は人狼・狂人）は、保存されていた左上と重なるので空ける。
    expect(r.se).toBeNull()
    expect(Object.values(r).filter((v) => v === 'evil')).toHaveLength(1)
  })

  it('足りない方向は初期配置で補い、知らない値は無視する', () => {
    const r = normalizeFlickLayout({ n: 'medium', e: 'xxx', sw: null })
    expect(r.n).toBe('medium')
    // 右は知らない値なので初期配置（誤記取消）のまま。左（初期配置は霊媒師）は、保存されていた上の霊媒師と重なるので空ける。
    expect(r.e).toBe(DEFAULT_FLICK_CO_LAYOUT.e)
    expect(r.w).toBeNull()
    expect(r.sw).toBeNull()
    expect(r.s).toBe(DEFAULT_FLICK_CO_LAYOUT.s)
  })
})
