import { lazy, Suspense, useEffect, useState } from 'react'
import './App.css'
import { useGameStore } from './store/gameStore'
import { PlayersScreen } from './components/PlayersScreen'
import { ConfigScreen } from './components/ConfigScreen'
import { DayScreen } from './components/DayScreen'
import { VoteScreen } from './components/VoteScreen'
import { NightScreen } from './components/NightScreen'
import { HistoryScreen } from './components/HistoryScreen'
import { SaveScreen } from './components/SaveScreen'
import { RosterScreen } from './components/RosterScreen'
import { AiLogScreen } from './components/AiLogScreen'
import { InfoScreen } from './components/InfoScreen'
import { useUiStore } from './store/uiStore'
import { WINNER_LABELS } from './domain/types'
import { isShownAlive } from './domain/visibility'
import { viewpointSelf } from './domain/viewpoint'

// 音声入力の試作は大きな部品（音声モデルの実行環境）を使うため、タブを開いたときだけ読み込む。
const VoiceLabScreen = lazy(() => import('./components/VoiceLabScreen').then((m) => ({ default: m.VoiceLabScreen })))

type Tab = 'roster' | 'players' | 'config' | 'day' | 'vote' | 'night' | 'history' | 'ailog' | 'save' | 'info' | 'voice'

const TABS: { key: Tab; label: string }[] = [
  { key: 'roster', label: '参加者選出' },
  { key: 'players', label: 'プレイヤー登録' },
  { key: 'day', label: '昼・CO' },
  { key: 'vote', label: '投票' },
  { key: 'night', label: '夜' },
  { key: 'history', label: '訂正' },
  { key: 'ailog', label: 'AI記録' },
  { key: 'save', label: '保存・終了' },
  { key: 'config', label: '設定' },
  { key: 'info', label: '情報' },
]

function App() {
  const [tab, setTab] = useState<Tab>('players')
  const game = useGameStore((s) => s.game)
  const setPhase = useGameStore((s) => s.setPhase)
  const showVoiceLab = useUiStore((s) => s.showVoiceLab)
  // 設定「投票ボード」：投票タブをデスクトップ版と同じ投票ボードにする（標準）。
  const voteBoard = useUiStore((s) => s.voteBoardInBrowser)
  const nightLikeDesktop = useUiStore((s) => s.nightLikeDesktopInBrowser)
  const dayLikeDesktop = useUiStore((s) => s.dayLikeDesktopInBrowser)
  // プレイヤー目線の記録モードではAIプレイヤーを使わないので、AI記録のタブは出さない。
  const viewpoint = !!game.meta.viewpoint
  const baseTabs = viewpoint ? TABS.filter((t) => t.key !== 'ailog') : TABS
  const tabs = showVoiceLab ? [...baseTabs, { key: 'voice' as Tab, label: '音声（試作）' }] : baseTabs

  // その夜の死亡は、昼フェイズに戻るまで生存数から引かない（isShownAlive）。
  const aliveCount = game.players.filter((p) => isShownAlive(game, p)).length

  // 議論中にうっかり投票タブへ移動しないよう、また昼の間は夜の操作をできないよう、
  // フェイズの進み具合に応じてタブ自体をロックする（誤操作防止）。
  // プレイヤー目線の記録モードでは議論タイマーを使わないので、昼からいつでも投票へ移れる。
  const voteUnlocked = game.phase !== 'setup' && (game.phase !== 'day' || game.discussionEnded || viewpoint)
  const nightUnlocked = game.phase === 'night' || game.finished
  const tabLocked = (key: Tab): boolean => {
    if (key === 'vote') return !voteUnlocked
    if (key === 'night') return !nightUnlocked
    return false
  }

  function goToVote() {
    setPhase('vote')
    setTab('vote')
  }

  function goToNight() {
    setPhase('night')
    setTab('night')
  }

  // 勝敗が確定したら、自動的に保存・終了タブへ移行する。
  useEffect(() => {
    if (game.finished) setTab('save')
  }, [game.finished])

  return (
    <div className="app">
      <header className="app-header">
        <h1>人狼GM記録ツール</h1>
        <div className="status-bar">
          <span>{game.day}日目</span>
          <span>生存 {aliveCount}/{game.players.length}</span>
          <span>{game.finished ? `終了（${game.winner ? WINNER_LABELS[game.winner].replace('陣営', '') : ''}）` : '進行中'}</span>
          {/* プレイヤー目線の記録モードでは、誰の目線かを出す。 */}
          {viewpoint && <span className="viewpoint-status">目線：{viewpointSelf(game)?.displayName ?? '自分を未選択'}</span>}
        </div>
      </header>
      <nav className="tabs">
        {tabs.map((t) => (
          <button
            key={t.key}
            className={tab === t.key ? 'active' : ''}
            disabled={tabLocked(t.key)}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'roster' && <RosterScreen onApplied={() => setTab('players')} />}
        {tab === 'players' && <PlayersScreen onRegistered={() => setTab('day')} allowViewpoint />}
        {tab === 'day' && <DayScreen onGoToVote={goToVote} claimMatrix seatBoard={dayLikeDesktop} sortableSections={dayLikeDesktop} />}
        {tab === 'vote' && <VoteScreen onGoToNight={goToNight} showBoard={voteBoard} />}
        {tab === 'night' && <NightScreen onNextDay={() => setTab('day')} seatList={nightLikeDesktop} resultMatrix={nightLikeDesktop} />}
        {tab === 'history' && <HistoryScreen />}
        {tab === 'ailog' && <AiLogScreen />}
        {tab === 'save' && <SaveScreen />}
        {tab === 'config' && <ConfigScreen />}
        {tab === 'info' && <InfoScreen />}
        {tab === 'voice' && showVoiceLab && (
          <Suspense fallback={<p className="hint">読み込み中…</p>}>
            <VoiceLabScreen />
          </Suspense>
        )}
      </main>
    </div>
  )
}

export default App
