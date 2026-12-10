import { describe, expect, it } from 'vitest'
import { migrateUiSettings } from './uiStore'

describe('表示設定の移行', () => {
  it('前の版の設定は、昼・投票を一度だけデスクトップ版の形にし、ほかの設定は残す', () => {
    const old = { theme: 'dark', voteBoardInBrowser: false, dayLikeDesktopInBrowser: false, nightLikeDesktopInBrowser: false }
    expect(migrateUiSettings(old, 0)).toEqual({ ...old, voteBoardInBrowser: true, dayLikeDesktopInBrowser: true })
  })

  it('移行したあとに従来の形へ戻した設定は、そのまま残す', () => {
    const saved = { voteBoardInBrowser: false, dayLikeDesktopInBrowser: false }
    expect(migrateUiSettings(saved, 1)).toBe(saved)
  })
})
