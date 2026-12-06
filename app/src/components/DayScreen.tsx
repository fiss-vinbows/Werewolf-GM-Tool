import { Fragment, useEffect, useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { DEFAULT_ROLE_NAMES, type CoStatus, type ResultClaimKind, type RoleKey } from '../domain/types'
import { formatWolfResult } from '../domain/resultLabel'
import { CoBoard } from './CoBoard'
import { comparePlayers } from '../domain/playerOrder'
import { canSpeak } from '../domain/speech'
import { AiCoNotice } from './AiCoNotice'
import { ResultClaimMatrix } from './ResultClaimMatrix'
import { SortableSections } from './SortableSections'
import { DEFAULT_DAY_SECTION_ORDER, useUiStore, type DaySectionKey } from '../store/uiStore'
import { TimerMinutesField } from './WheelField'
import { SeatViewControls, useSeatView } from './SeatPlayerList'

const CO_STATUS_LABELS: Record<CoStatus, string> = {
  active: 'CO中',
  retracted: '撤回',
  changed: '変更',
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

// hideCoBoard：COボードを別の場所（デスクトップ版の左の参加者一覧）に出すときは、ここでは表示しない。
// claimMatrix：公表結果の履歴を、結果を出した人ごと・1日目／2日目…の表で出す（デスクトップ版）。
export function DayScreen({
  onGoToVote,
  hideCoBoard = false,
  claimMatrix = false,
  sortableSections = false,
  seatBoard = false,
}: {
  onGoToVote?: () => void
  hideCoBoard?: boolean
  claimMatrix?: boolean
  // 役職CO・公表結果の履歴・備考の欄を、ドラッグで並べ替えられるようにする（デスクトップ版）。
  sortableSections?: boolean
  // 昼をデスクトップ版に合わせる（ブラウザ版の設定）：席順のCOボードを、デスクトップ版の左の参加者欄と同じ見た目にする。
  seatBoard?: boolean
}) {
  const game = useGameStore((s) => s.game)
  const retractCoRecord = useGameStore((s) => s.retractCoRecord)
  const retractResultClaim = useGameStore((s) => s.retractResultClaim)
  const startDayTimer = useGameStore((s) => s.startDayTimer)
  const pauseDayTimer = useGameStore((s) => s.pauseDayTimer)
  const resetDayTimer = useGameStore((s) => s.resetDayTimer)
  const setDayTimerMinutes = useGameStore((s) => s.setDayTimerMinutes)
  const endDiscussion = useGameStore((s) => s.endDiscussion)
  const updateMeta = useGameStore((s) => s.updateMeta)
  const sectionOrder = useUiStore((s) => s.daySectionOrder)
  const setSectionOrder = useUiStore((s) => s.setDaySectionOrder)
  const quickCo = useUiStore((s) => s.quickCoInBrowser)
  // 席順のCOボード（クイックCO）にするか。昼をデスクトップ版に合わせるときは、クイックCOの設定に関係なく席順にする。
  const seatView = quickCo || seatBoard
  // 実役職の表示・番号の表示・並べ方は、投票ボード・夜の一覧と同じ設定を使う。
  const seat = useSeatView()

  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const kindLabel = (kind: ResultClaimKind) => roleName(kind === 'guard' ? 'bodyguard' : kind)

  // タイマー表示を1秒ごとに更新するためだけの再描画トリガー。
  const [, forceTick] = useState(0)
  useEffect(() => {
    if (!game.dayTimer.running) return
    const id = setInterval(() => forceTick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [game.dayTimer.running])

  const remainingMs = Math.max(
    0,
    game.dayTimer.remainingMs - (game.dayTimer.running && game.dayTimer.startedAt ? Date.now() - new Date(game.dayTimer.startedAt).getTime() : 0),
  )

  // タイマーが0になったら、うっかり投票へ進めないよう議論終了フラグを自動で立てる。
  useEffect(() => {
    if (remainingMs === 0 && !game.discussionEnded) endDiscussion()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingMs, game.discussionEnded])

  // 並べ替えられる欄（役職CO・公表結果の履歴・備考）。
  const sections: Record<DaySectionKey, { title: string; node: React.ReactNode }> = {
    co: {
      title: '役職CO',
      node: (
        <section className="card">
          <h2>役職CO</h2>
          {hideCoBoard ? (
            <p className="hint">COと結果の記録は、左の参加者一覧で行います（役職ラベル・白丸／黒丸をプレイヤーへドラッグ）。</p>
          ) : (
            <>
              {seatView && <SeatViewControls />}
              {/* dt-seat-board：デスクトップ版の左の参加者欄と同じ札の見た目。昼をデスクトップ版に合わせるときは行の間隔も詰める。 */}
              <div className={seatView ? `dt-seat-board${seatBoard ? ' dt-seat-board-compact' : ''}` : undefined}>
                <CoBoard
                  {...(seatView
                    ? {
                        layout: 'seats' as const,
                        flickCo: true,
                        showCoLabel: true,
                        quickMedium: true,
                        playerOrder: comparePlayers(seat.sortMode),
                        hideTrueRoles: !seat.showRoles,
                        showSeatNumbers: seat.showSeatNumbers,
                        renderLead: seat.roleTag,
                      }
                    : {})}
                />
              </div>
            </>
          )}
          {/* COの記録の表。昼をデスクトップ版に合わせるときは、COボードの札で分かるので出さない（撤回はクイックCOで行う）。 */}
          {!seatBoard && (
          <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>日</th>
                <th>投票番目</th>
                <th>プレイヤー</th>
                <th>主張役職</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {game.coRecords
                .slice()
                .sort((a, b) => b.eventOrder - a.eventOrder)
                .map((c) => {
                  const p = game.players.find((pl) => pl.id === c.playerId)
                  return (
                    <tr key={c.id}>
                      <td>{c.day}日目</td>
                      <td>{c.afterVoteCount != null ? `${c.afterVoteCount}票目の後` : '－'}</td>
                      <td>{p?.displayName}</td>
                      <td>
                        {roleName(c.claimedRole)}（{CO_STATUS_LABELS[c.status]}）
                      </td>
                      <td>{c.status === 'active' && p && canSpeak(game, p.id) && <button onClick={() => retractCoRecord(c.id)}>撤回</button>}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
          </div>
          )}
        </section>
      ),
    },
    memo: {
      title: '備考',
      node: (
        <section className="card">
          <h2>備考</h2>
          <textarea
            value={game.meta.memo}
            onChange={(e) => updateMeta({ memo: e.target.value })}
            placeholder="自由に記入してください"
            rows={4}
            style={{ width: '100%', boxSizing: 'border-box' }}
          />
        </section>
      ),
    },
    claims: {
      title: '公表結果の履歴',
      node: (
        <section className="card">
          <h2>公表結果の履歴（予言・霊媒・護衛の結果開示はCOボードのドラッグで記録）</h2>
          {claimMatrix ? (
            <ResultClaimMatrix />
          ) : (
          <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>公表日</th>
                <th>対象日</th>
                <th>内容</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {game.resultClaims
                .slice()
                .sort((a, b) => b.eventOrder - a.eventOrder)
                .map((c) => {
                  const speaker = game.players.find((p) => p.id === c.speakerId)
                  const target = game.players.find((p) => p.id === c.targetId)
                  const resultText = c.result === 'guarded' ? '護衛（○）' : c.result === 'guard-success' ? '護衛成功（G）' : formatWolfResult(c.result, game.meta.resultLabelStyle)
                  const content = `${kindLabel(c.kind)}：${speaker?.displayName}→${target?.displayName}：${resultText}`
                  return (
                    <tr key={c.id}>
                      <td>{c.announcedDay}日目</td>
                      <td>{c.targetDay}番目</td>
                      <td>{c.retracted ? `(訂正済) ${content}` : content}</td>
                      <td>{!c.retracted && speaker && canSpeak(game, speaker.id) && <button onClick={() => retractResultClaim(c.id)}>訂正</button>}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
          </div>
          )}
        </section>
      ),
    },
  }

  return (
    <div className="screen">
      <section className="card">
        <h2>日数・進行</h2>
        {game.day === 1 && game.day1WhiteNotice && (
          <p>
            初日白（{roleName('seer')}への通知対象）:{' '}
            <b>{game.players.find((p) => p.id === game.day1WhiteNotice)?.displayName}</b>
          </p>
        )}
        <div className="row">
          <span>現在: {game.day}日目</span>
          {game.discussionEnded ? (
            <button onClick={() => onGoToVote?.()}>投票に移る →</button>
          ) : (
            <span className="hint">（議論タイマーが0になるか、「議論を切り上げる」を押すと投票に移れます）</span>
          )}
        </div>
        <div className="row">
          <span className={`timer-display${remainingMs === 0 ? ' timer-zero' : ''}`}>{formatCountdown(remainingMs)}</span>
          {game.dayTimer.running ? (
            <button onClick={() => pauseDayTimer()}>一時停止</button>
          ) : (
            <button onClick={() => startDayTimer()} disabled={remainingMs === 0}>
              {remainingMs < game.dayTimer.durationMs ? '再開' : '議論タイマー開始'}
            </button>
          )}
          <button onClick={() => resetDayTimer()}>リセット</button>
          <label>
            残り時間設定（分）
            <TimerMinutesField minutes={Math.round(game.dayTimer.durationMs / 60000)} onCommit={setDayTimerMinutes} />
          </label>
          {!game.discussionEnded && <button onClick={() => endDiscussion()}>議論を切り上げる</button>}
        </div>
      </section>

      <AiCoNotice context="day" />

      {sortableSections ? (
        // デスクトップ版：欄の右上のつまみをドラッグして並べ替える（並び順は表示設定として保存）。
        <SortableSections order={sectionOrder} sections={sections} onReorder={setSectionOrder} />
      ) : (
        DEFAULT_DAY_SECTION_ORDER.map((k) => <Fragment key={k}>{sections[k].node}</Fragment>)
      )}
    </div>
  )
}
