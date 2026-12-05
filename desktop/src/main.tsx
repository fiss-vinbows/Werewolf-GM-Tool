import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// GM記録ツール本体の見た目（配色・カード・CO盤など）をそのまま使い、その上にデスクトップ用の配置を重ねる。
import '@app/index.css'
import '@app/App.css'
import './desktop.css'
import App from './App'
import { applyTheme, useUiStore } from '@app/store/uiStore'
import { setupFilePersistence } from './storage'

const root = createRoot(document.getElementById('root')!)

// 記録をデータフォルダのファイルから読み込んでから画面を出す（古い状態が一瞬見えないようにする）。
setupFilePersistence()
  .catch((e) => console.error('記録の読み込みに失敗しました', e))
  .finally(() => {
    applyTheme(useUiStore.getState().theme)
    useUiStore.subscribe((s) => applyTheme(s.theme))
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
