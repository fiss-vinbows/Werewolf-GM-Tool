import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { PlayerSortMode } from '../domain/playerOrder'
import { DEFAULT_FLICK_CO_LAYOUT, normalizeFlickLayout, type FlickCoLayout } from '../domain/flickLayout'

// 昼の画面で並べ替えられる欄（デスクトップ版）。
export type DaySectionKey = 'co' | 'claims'
export const DEFAULT_DAY_SECTION_ORDER: DaySectionKey[] = ['co', 'claims']

// 保存された並び順を確かめる。知らない欄は捨て、足りない欄は初期の並びの順で後ろに足す。
export function normalizeDaySectionOrder(order: unknown): DaySectionKey[] {
  const known = Array.isArray(order) ? order.filter((k): k is DaySectionKey => DEFAULT_DAY_SECTION_ORDER.includes(k as DaySectionKey)) : []
  const unique = [...new Set(known)]
  return [...unique, ...DEFAULT_DAY_SECTION_ORDER.filter((k) => !unique.includes(k))]
}

// 画面の配色。'system' は端末（OS・ブラウザ）の設定に合わせる。
export type ThemeMode = 'system' | 'light' | 'dark'

// クイックCO・投票の操作方法。
//  flick … 押したままずらして離す（フリック入力・ドラッグ）
//  tap   … 2回タップ（名前→役職、「投票」→投票先）
export type QuickInputMode = 'flick' | 'tap'

// 保存された設定を今の版に合わせる。
// 版1：ブラウザ版の昼・投票はデスクトップ版の形を標準にした。前の標準（従来の形）が保存されている人も、一度だけ切り替える。
export function migrateUiSettings(persisted: unknown, version: number): unknown {
  if (version >= 1) return persisted
  return { ...(persisted ?? {}), voteBoardInBrowser: true, dayLikeDesktopInBrowser: true }
}

// 表示に関する設定。ゲーム記録とは別に保存し、新規ゲームやリセットでも消えない。
type UiStore = {
  theme: ThemeMode
  setTheme: (theme: ThemeMode) => void
  // 開発用：音声入力の試作（段階1）のタブを表示するか。
  showVoiceLab: boolean
  setShowVoiceLab: (show: boolean) => void
  // クイックCOシステム（フリック入力式のCOメニュー）の配置（デスクトップ版の昼で使う）。
  flickCoLayout: FlickCoLayout
  setFlickCoLayout: (layout: FlickCoLayout) => void
  // クイックCO・投票の操作方法（デスクトップ版・ブラウザ版で共通の設定項目）。
  quickInputMode: QuickInputMode
  setQuickInputMode: (mode: QuickInputMode) => void
  // ブラウザ版の投票タブで、デスクトップ版と同じ投票ボード（名簿を左右に並べ、「投票」を投票先へドラッグ）を使うか。
  voteBoardInBrowser: boolean
  setVoteBoardInBrowser: (on: boolean) => void
  // ブラウザ版の夜の画面を、デスクトップ版と同じ見た目（1人1行の参加者一覧・結果の表）にする（試用）。
  nightLikeDesktopInBrowser: boolean
  setNightLikeDesktopInBrowser: (on: boolean) => void
  // ブラウザ版の昼の画面を、デスクトップ版と同じ見た目（席順のCOボード・欄の並べ替え）にするか。
  dayLikeDesktopInBrowser: boolean
  setDayLikeDesktopInBrowser: (on: boolean) => void
  // ブラウザ版の席順の一覧（昼・投票ボード・夜）にプレイヤー番号を出すか。
  seatNumbersInBrowser: boolean
  setSeatNumbersInBrowser: (on: boolean) => void
  // クイックCO表示（席順の一覧）での、実役職の表示と並べ方。
  coShowRoles: boolean
  setCoShowRoles: (on: boolean) => void
  coSortMode: PlayerSortMode
  setCoSortMode: (mode: PlayerSortMode) => void
  // 昼の画面の欄（役職CO・公表結果の履歴・備考）の並び順（デスクトップ版でドラッグして変える）。
  daySectionOrder: DaySectionKey[]
  setDaySectionOrder: (order: DaySectionKey[]) => void
}

export const useUiStore = create<UiStore>()(
  persist(
    (set) => ({
      theme: 'system',
      setTheme: (theme) => set({ theme }),
      showVoiceLab: false,
      setShowVoiceLab: (showVoiceLab) => set({ showVoiceLab }),
      flickCoLayout: DEFAULT_FLICK_CO_LAYOUT,
      setFlickCoLayout: (flickCoLayout) => set({ flickCoLayout }),
      quickInputMode: 'flick',
      setQuickInputMode: (quickInputMode) => set({ quickInputMode }),
      voteBoardInBrowser: true,
      setVoteBoardInBrowser: (voteBoardInBrowser) => set({ voteBoardInBrowser }),
      nightLikeDesktopInBrowser: false,
      setNightLikeDesktopInBrowser: (nightLikeDesktopInBrowser) => set({ nightLikeDesktopInBrowser }),
      dayLikeDesktopInBrowser: true,
      setDayLikeDesktopInBrowser: (dayLikeDesktopInBrowser) => set({ dayLikeDesktopInBrowser }),
      seatNumbersInBrowser: true,
      setSeatNumbersInBrowser: (seatNumbersInBrowser) => set({ seatNumbersInBrowser }),
      coShowRoles: true,
      setCoShowRoles: (coShowRoles) => set({ coShowRoles }),
      coSortMode: 'seat',
      setCoSortMode: (coSortMode) => set({ coSortMode }),
      daySectionOrder: DEFAULT_DAY_SECTION_ORDER,
      setDaySectionOrder: (order) => set({ daySectionOrder: normalizeDaySectionOrder(order) }),
    }),
    {
      name: 'wolf-gm-tool-ui',
      version: 1,
      migrate: (persisted, version) => migrateUiSettings(persisted, version) as UiStore,
      // 保存データにない・古い配置は初期配置で補う。
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<UiStore>
        return {
          ...current,
          ...p,
          quickInputMode: p.quickInputMode === 'tap' ? 'tap' : 'flick',
          flickCoLayout: normalizeFlickLayout(p.flickCoLayout),
          daySectionOrder: normalizeDaySectionOrder(p.daySectionOrder),
        }
      },
    },
  ),
)

// <html data-theme="..."> を切り替えて、index.css の配色を反映する。
export function applyTheme(theme: ThemeMode) {
  const root = document.documentElement
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
}
