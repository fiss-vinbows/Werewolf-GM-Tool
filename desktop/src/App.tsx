import { useEffect, useState } from 'react'
import { useGameStore } from '@app/store/gameStore'
import { RosterScreen } from '@app/components/RosterScreen'
import { PlayersScreen } from '@app/components/PlayersScreen'
import { DayScreen } from '@app/components/DayScreen'
import { VoteScreen } from '@app/components/VoteScreen'
import { NightScreen } from '@app/components/NightScreen'
import { SaveScreen } from '@app/components/SaveScreen'
import { ConfigScreen } from '@app/components/ConfigScreen'
import { InfoScreen } from '@app/components/InfoScreen'
import { WINNER_LABELS, type GamePhase } from '@app/domain/types'
import { isShownAlive } from '@app/domain/visibility'
import { isViewpointSimpleVote, viewpointSelf } from '@app/domain/viewpoint'
import { PlayerPanel } from './components/PlayerPanel'
import { PanelResizer } from './components/PanelResizer'
import { useDesktopUiStore, VOTE_BOARD_MIN_WIDTH } from './desktopUiStore'
import { SidePanel } from './components/SidePanel'
import { DataScreen } from './components/DataScreen'

// 中央の欄に出す画面。進行（昼・投票・夜）と、準備・終了・設定などの画面。
type View = 'roster' | 'players' | 'day' | 'vote' | 'night' | 'save' | 'data' | 'config' | 'info'

const PROGRESS_VIEWS: { key: View; label: string }[] = [
  { key: 'roster', label: '参加者選出' },
  { key: 'players', label: 'プレイヤー登録' },
  { key: 'day', label: '昼・CO' },
  { key: 'vote', label: '投票' },
  { key: 'night', label: '夜' },
  { key: 'save', label: '勝敗・終了' },
]

const MENU_VIEWS: { key: View; label: string }[] = [
  { key: 'data', label: '記録ファイル' },
  { key: 'config', label: '設定' },
  { key: 'info', label: '情報' },
]

const PHASE_LABELS: Record<GamePhase, string> = {
  setup: '準備',
  day: '昼',
  vote: '投票',
  execution: '処刑',
  night: '夜',
  morning: '朝',
  finished: '終了',
}

// 進行の場面に合う中央の画面。
function viewForPhase(phase: GamePhase, finished: boolean): View {
  if (finished || phase === 'finished') return 'save'
  if (phase === 'setup') return 'players'
  if (phase === 'vote' || phase === 'execution') return 'vote'
  if (phase === 'night') return 'night'
  return 'day'
}

// 入力欄で文字を打っているときは、キーボードの操作を横取りしない。
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

export default function App() {
  const game = useGameStore((s) => s.game)
  const setPhase = useGameStore((s) => s.setPhase)
  const undo = useGameStore((s) => s.undo)
  const [view, setView] = useState<View>(() => viewForPhase(game.phase, game.finished))
  const savedPanelWidth = useDesktopUiStore((s) => s.playerPanelWidth)
  // 投票中は参加者欄が2列の投票ボードになるので、狭すぎないように広げて表示する。
  // プレイヤー目線で処刑者だけを記録するときは、投票ボードを出さないので広げない。
  const panelMinWidth =
    (game.phase === 'vote' || game.phase === 'execution') && !game.finished && !isViewpointSimpleVote(game) ? VOTE_BOARD_MIN_WIDTH : 0
  const panelWidth = Math.max(savedPanelWidth, panelMinWidth)

  // 場面が進んだら（夜→次の日など）中央の画面も追従する。
  useEffect(() => {
    setView(viewForPhase(game.phase, game.finished))
  }, [game.phase, game.finished])

  // Ctrl+Z で直前の操作を1つ戻す（「訂正」欄のボタンと同じ）。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !isTyping(e.target)) {
        e.preventDefault()
        if (useGameStore.getState().game.history.length > 0) undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo])

  // ブラウザ版と同じく、議論が終わるまで投票へ、昼の間は夜へ進めないようにする（誤操作防止）。
  // プレイヤー目線の記録モードでは議論タイマーを使わないので、昼からいつでも投票へ移れる。
  const voteUnlocked = game.phase !== 'setup' && (game.phase !== 'day' || game.discussionEnded || !!game.meta.viewpoint)
  const nightUnlocked = game.phase === 'night' || game.finished
  const locked = (v: View) => (v === 'vote' ? !voteUnlocked : v === 'night' ? !nightUnlocked : false)

  // その夜の死亡は、昼フェイズに戻るまで生存数から引かない（isShownAlive）。
  const aliveCount = game.players.filter((p) => isShownAlive(game, p)).length
  const status = game.finished
    ? `終了（${game.winner ? WINNER_LABELS[game.winner] : ''}）`
    : `${game.day}日目・${PHASE_LABELS[game.phase]}`
  // プレイヤー目線の記録モードでは、誰の目線かを出す。
  const self = viewpointSelf(game)
  const viewpointLabel = game.meta.viewpoint ? `プレイヤー目線（${self?.displayName ?? '自分を未選択'}）` : null

  return (
    <div className="dt-app">
      <header className="dt-header">
        <h1>人狼GM記録ツール</h1>
        <span className="dt-status">{status}</span>
        <span className="dt-status">
          生存 {aliveCount}/{game.players.length}
        </span>
        {viewpointLabel && <span className="dt-status dt-viewpoint-status">{viewpointLabel}</span>}
        <nav className="dt-progress">
          {PROGRESS_VIEWS.map((v) => (
            <button
              key={v.key}
              className={view === v.key ? 'active' : ''}
              disabled={locked(v.key)}
              onClick={() => setView(v.key)}
            >
              {v.label}
            </button>
          ))}
        </nav>
        <nav className="dt-menu">
          <button
            disabled={game.history.length === 0}
            title="直前の操作を1つ戻す（Ctrl+Z）"
            onClick={() => undo()}
          >
            1つ戻る
          </button>
          {MENU_VIEWS.map((v) => (
            <button key={v.key} className={view === v.key ? 'active' : ''} onClick={() => setView(v.key)}>
              {v.label}
            </button>
          ))}
        </nav>
      </header>

      <div className="dt-body" style={{ gridTemplateColumns: `${panelWidth}px 6px minmax(0, 1fr) minmax(300px, 380px)` }}>
        <PlayerPanel />
        <PanelResizer minWidth={panelMinWidth || undefined} />

        <main className="dt-panel dt-center">
          {view === 'roster' && <RosterScreen onApplied={() => setView('players')} />}
          {view === 'players' && <PlayersScreen onRegistered={() => setView('day')} hideNameTable allowViewpoint />}
          {view === 'day' && (
            <DayScreen
              hideCoBoard
              claimMatrix
              sortableSections
              onGoToVote={() => {
                setPhase('vote')
                setView('vote')
              }}
            />
          )}
          {view === 'vote' && (
            <VoteScreen
              hideVoteColumns
              onGoToNight={() => {
                setPhase('night')
                setView('night')
              }}
            />
          )}
          {view === 'night' && <NightScreen hideRoleRoster resultMatrix onNextDay={() => setView('day')} />}
          {view === 'save' && <SaveScreen />}
          {view === 'data' && <DataScreen />}
          {/* 設定はブラウザ版と同じ画面（クイックCOの配置を含む）。ブラウザ版の画面の形の切り替えだけ出さない。 */}
          {view === 'config' && <ConfigScreen hideBrowserLayout />}

          {view === 'info' && <InfoScreen />}
        </main>

        <SidePanel />
      </div>
    </div>
  )
}
