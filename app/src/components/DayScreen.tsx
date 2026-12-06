import { Fragment, useEffect, useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { DEFAULT_ROLE_NAMES, type CoStatus, type Player, type ResultClaimKind, type RoleKey } from '../domain/types'
import { formatWolfResult } from '../domain/resultLabel'
import { CoBoard } from './CoBoard'
import { comparePlayers } from '../domain/playerOrder'
import { ROLE_COLORS } from '../domain/roleColors'
import { canSpeak } from '../domain/speech'
import { AiCoNotice } from './AiCoNotice'
import { ResultClaimMatrix } from './ResultClaimMatrix'
import { SortableSections } from './SortableSections'
import { DEFAULT_DAY_SECTION_ORDER, useUiStore, type DaySectionKey } from '../store/uiStore'
import { TimerMinutesField } from './WheelField'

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
}: {
  onGoToVote?: () => void
  hideCoBoard?: boolean
  claimMatrix?: boolean
  // 役職CO・公表結果の履歴・備考の欄を、ドラッグで並べ替えられるようにする（デスクトップ版）。
  sortableSections?: boolean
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
  const showRoles = useUiStore((s) => s.coShowRoles)
  const setShowRoles = useUiStore((s) => s.setCoShowRoles)
  const sortModeRaw = useUiStore((s) => s.coSortMode)
  const setSortMode = useUiStore((s) => s.setCoSortMode)
  // 実役職を隠しているときに役職順で並べると役職が分かってしまうので、番号順に固定する。
  const sortMode = showRoles ? sortModeRaw : 'seat'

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
              {quickCo && (
                <div className="co-view-controls">
                  <label className="toggle-with-labels" style={{ flexDirection: 'row', whiteSpace: 'nowrap' }} title="参加者に画面を見られるときは消してください">
                    <span className="toggle-switch">
                      <input type="checkbox" checked={showRoles} onChange={(e) => setShowRoles(e.target.checked)} />
                      <span className="toggle-slider" />
                    </span>
                    実役職を表示
                  </label>
                  <span className="co-sort" role="group" aria-label="並べ方">
                    {([['seat', '番号順'], ['role', '役職順']] as const).map(([k, label]) => (
                      <button
                        key={k}
                        className={sortMode === k ? 'active' : ''}
                        disabled={k === 'role' && !showRoles}
                        title={k === 'role' && !showRoles ? '実役職を消している間は使えません' : undefined}
                        onClick={() => setSortMode(k)}
                      >
                        {label}
                      </button>
                    ))}
                  </span>
                </div>
              )}
              <CoBoard
                {...(quickCo
                  ? {
                      layout: 'seats' as const,
                      flickCo: true,
                      showCoLabel: true,
                      quickMedium: true,
                      playerOrder: comparePlayers(sortMode),
                      hideTrueRoles: !showRoles,
                      renderLead: (p: Player) =>
                        showRoles ? (
                          <span className={`co-role-tag${p.actualRole ? '' : ' co-role-tag-empty'}`} style={p.actualRole ? { background: ROLE_COLORS[p.actualRole] } : undefined} title="実役職">
                            {p.actualRole ? roleName(p.actualRole) : '－'}
                          </span>
                        ) : null,
                    }
                  : {})}
              />
            </>
          )}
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
