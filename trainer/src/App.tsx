import { useTrainerStore, type Screen } from './store'
import ProgressScreen from './components/ProgressScreen'
import LogScreen from './components/LogScreen'
import SettingsScreen from './components/SettingsScreen'
import CompareScreen from './components/CompareScreen'
import { formatDuration } from './domain/stats'

const TABS: { key: Screen; label: string }[] = [
  { key: 'progress', label: '学習の進み具合' },
  { key: 'log', label: '対戦ログ' },
  { key: 'settings', label: '設定と開始・停止' },
  { key: 'compare', label: 'AIの強さ比べ' },
]

const STATUS_TEXT = { idle: '停止中', running: '学習中', saving: '保存して停止中…' } as const

export default function App() {
  const screen = useTrainerStore((s) => s.screen)
  const setScreen = useTrainerStore((s) => s.setScreen)
  const snap = useTrainerStore((s) => s.snapshot)
  return (
    <div className="app">
      <header className="app-header">
        <h1>人狼AI 学習ツール</h1>
        <span className={`status-badge status-${snap.status}`}>{STATUS_TEXT[snap.status]}</span>
        {snap.status !== 'idle' && <span className="muted">経過 {formatDuration(snap.elapsedSec)}</span>}
        <span className="demo-badge" title="学習エンジンはまだ無く、学習の数字は画面確認用のデモです（対戦ログはルールAI同士の本物の対戦）">デモ表示</span>
      </header>
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={screen === t.key} className={screen === t.key ? 'tab active' : 'tab'} onClick={() => setScreen(t.key)}>
            {t.label}
          </button>
        ))}
      </nav>
      <main className="app-main">
        {screen === 'progress' && <ProgressScreen />}
        {screen === 'log' && <LogScreen />}
        {screen === 'settings' && <SettingsScreen />}
        {screen === 'compare' && <CompareScreen />}
      </main>
    </div>
  )
}
