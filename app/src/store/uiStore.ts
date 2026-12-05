import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_FLICK_CO_LAYOUT, normalizeFlickLayout, type FlickCoLayout } from '../domain/flickLayout'

// 画面の配色。'system' は端末（OS・ブラウザ）の設定に合わせる。
export type ThemeMode = 'system' | 'light' | 'dark'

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
    }),
    {
      name: 'wolf-gm-tool-ui',
      // 保存データにない・古い配置は初期配置で補う。
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<UiStore>
        return { ...current, ...p, flickCoLayout: normalizeFlickLayout(p.flickCoLayout) }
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
