import { describe, expect, it } from 'vitest'
import { FLICK_THRESHOLD_PX, flickDirection } from './flickDirection'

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
