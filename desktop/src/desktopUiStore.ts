// デスクトップ版だけの表示設定（参加者欄の幅・番号や実役職の表示・並べ方）。
// 試合の記録とは別に保存し、アプリを閉じても残る（storage.ts でデータフォルダのファイルに保存）。
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { PlayerSortMode } from './playerOrder'

export const PLAYER_PANEL_WIDTH = { min: 200, max: 640, default: 300 }
// 投票中は同じ名簿を2列並べるので、参加者欄をこれより狭くしない（保存した幅は変えず、表示だけ広げる）。
export const VOTE_BOARD_MIN_WIDTH = 420

export function clampPanelWidth(w: number): number {
  return Math.round(Math.min(PLAYER_PANEL_WIDTH.max, Math.max(PLAYER_PANEL_WIDTH.min, w)))
}

type DesktopUiStore = {
  playerPanelWidth: number
  setPlayerPanelWidth: (w: number) => void
  // 実役職を表示するか（参加者に画面を見られるときは消す）。
  showRoles: boolean
  setShowRoles: (v: boolean) => void
  // プレイヤー番号（席の番号）を表示するか。
  showSeatNumbers: boolean
  setShowSeatNumbers: (v: boolean) => void
  sortMode: PlayerSortMode
  setSortMode: (m: PlayerSortMode) => void
}

export const useDesktopUiStore = create<DesktopUiStore>()(
  persist(
    (set) => ({
      playerPanelWidth: PLAYER_PANEL_WIDTH.default,
      setPlayerPanelWidth: (w) => set({ playerPanelWidth: clampPanelWidth(w) }),
      showRoles: true,
      setShowRoles: (showRoles) => set({ showRoles }),
      showSeatNumbers: true,
      setShowSeatNumbers: (showSeatNumbers) => set({ showSeatNumbers }),
      sortMode: 'seat',
      setSortMode: (sortMode) => set({ sortMode }),
    }),
    { name: 'wolf-desktop-ui' },
  ),
)
