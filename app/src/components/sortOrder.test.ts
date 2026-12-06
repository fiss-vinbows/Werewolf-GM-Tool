import { describe, expect, it } from 'vitest'
import { insertIndexAt, moveKey } from './sortOrder'
import { normalizeDaySectionOrder } from '../store/uiStore'

describe('moveKey', () => {
  const list = ['a', 'b', 'c', 'd']

  it('前へ動かす', () => {
    expect(moveKey(list, 'c', 0)).toEqual(['c', 'a', 'b', 'd'])
    expect(moveKey(list, 'd', 1)).toEqual(['a', 'd', 'b', 'c'])
  })

  it('後ろへ動かす（差し込む位置は動かす前の並びで数える）', () => {
    expect(moveKey(list, 'a', 2)).toEqual(['b', 'a', 'c', 'd'])
    expect(moveKey(list, 'a', 4)).toEqual(['b', 'c', 'd', 'a'])
  })

  it('自分の前後に置いたときは変わらない', () => {
    expect(moveKey(list, 'b', 1)).toEqual(list)
    expect(moveKey(list, 'b', 2)).toEqual(list)
  })

  it('知らないキーは何もしない', () => {
    expect(moveKey(list, 'x', 0)).toEqual(list)
  })
})

describe('insertIndexAt', () => {
  it('中央より上なら、その欄の前に差し込む', () => {
    const mids = [100, 300, 500]
    expect(insertIndexAt(mids, 50)).toBe(0)
    expect(insertIndexAt(mids, 200)).toBe(1)
    expect(insertIndexAt(mids, 450)).toBe(2)
    expect(insertIndexAt(mids, 900)).toBe(3)
  })
})

describe('normalizeDaySectionOrder', () => {
  it('保存がなければ初期の並び', () => {
    expect(normalizeDaySectionOrder(undefined)).toEqual(['co', 'claims'])
  })

  it('知らない欄・重複を捨て、足りない欄を後ろに足す', () => {
    // 備考は日数・進行の欄にまとめたので、古い並び順に残っていても捨てる。
    expect(normalizeDaySectionOrder(['claims', 'xxx', 'claims', 'seerList', 'memo'])).toEqual(['claims', 'co'])
  })
})
