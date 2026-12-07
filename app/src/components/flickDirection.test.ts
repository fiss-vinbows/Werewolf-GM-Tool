import { describe, expect, it } from 'vitest'
import { FLICK_THRESHOLD_PX, flickDirection, pickFlickDir } from './flickDirection'

describe('pickFlickDir', () => {
  const items = [
    { dir: 'n' as const },
    { dir: 'ne' as const, small: true },
    { dir: 'e' as const },
  ]

  it('真下に選択肢があればそれを選ぶ（小さい選択肢も含む）', () => {
    expect(pickFlickDir('ne', 'n', items)).toBe('ne')
    expect(pickFlickDir('e', 'ne', items)).toBe('e')
  })

  it('真下に何もなければ向きで選ぶ', () => {
    expect(pickFlickDir(null, 'n', items)).toBe('n')
  })

  it('小さい選択肢は向きだけでは選ばない', () => {
    expect(pickFlickDir(null, 'ne', items)).toBeNull()
  })

  it('2段の選択肢は、真下にあるときだけ段ごとに選ぶ（向きだけでは選ばない）', () => {
    const halves = [
      { dir: 'nw' as const, half: 'top' as const },
      { dir: 'nw' as const, half: 'bottom' as const },
    ]
    expect(pickFlickDir('nw-bottom', 'nw', halves)).toBe('nw-bottom')
    expect(pickFlickDir(null, 'nw', halves)).toBeNull()
  })

  it('選択肢のない向き・ずらしていないときは何も選ばない', () => {
    expect(pickFlickDir(null, 'sw', items)).toBeNull()
    expect(pickFlickDir(null, null, items)).toBeNull()
  })
})

describe('flickDirection', () => {
  it('ずらしが小さいときは方向なし（クリック扱い）', () => {
    expect(flickDirection(0, 0)).toBeNull()
    expect(flickDirection(FLICK_THRESHOLD_PX - 1, 0)).toBeNull()
  })

  it('8方向に分ける（画面の下向きが正）', () => {
    expect(flickDirection(50, 0)).toBe('e')
    expect(flickDirection(0, -50)).toBe('n')
    expect(flickDirection(-50, 0)).toBe('w')
    expect(flickDirection(0, 50)).toBe('s')
    expect(flickDirection(40, -40)).toBe('ne')
    expect(flickDirection(-40, -40)).toBe('nw')
    expect(flickDirection(-40, 40)).toBe('sw')
    expect(flickDirection(40, 40)).toBe('se')
  })

  it('境目に近い角度は近いほうの方向になる', () => {
    expect(flickDirection(50, -15)).toBe('e')
    expect(flickDirection(15, -50)).toBe('n')
  })
})
