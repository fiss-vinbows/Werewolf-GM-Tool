import { describe, expect, it } from 'vitest'
import { formatDuration, formatPercent, movingAverage, recentGain } from './stats'
import { defaultSettings, normalizeSettings, startBlocker } from './settings'

describe('stats', () => {
  it('経過時間を日本語で表す', () => {
    expect(formatDuration(75)).toBe('1分15秒')
    expect(formatDuration(3725)).toBe('1時間02分05秒')
    expect(formatDuration(-3)).toBe('0分00秒')
  })
  it('割合を百分率で表す', () => {
    expect(formatPercent(0.4567)).toBe('45.7%')
  })
  it('移動平均は先頭を手前の分だけで平均する', () => {
    expect(movingAverage([1, 3, 5, 7], 2)).toEqual([1, 2, 4, 6])
    expect(movingAverage([1, 2], 1)).toEqual([1, 2])
  })
  it('直近の伸びを出す', () => {
    expect(recentGain([1, 1, 3, 3], 2)).toBe(2)
    expect(recentGain([1, 2, 3], 2)).toBeNull()
  })
})

describe('settings', () => {
  it('不正な値を範囲内に直す', () => {
    const s = normalizeSettings({ runMinutes: 9999, autosaveMinutes: 0, targetRoles: [], opponent: 'x' as never }, 'D:/x')
    expect(s.runMinutes).toBe(180)
    expect(s.autosaveMinutes).toBe(1)
    expect(s.targetRoles).toEqual(['wolf'])
    expect(s.opponent).toBe('mix')
    expect(s.dataDir).toBe('D:/x')
  })
  it('保存先が無いと開始できない', () => {
    expect(startBlocker(defaultSettings(''))).not.toBeNull()
    expect(startBlocker(defaultSettings('D:/x'))).toBeNull()
  })
})
