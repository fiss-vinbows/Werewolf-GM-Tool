import { useState } from 'react'
import { useGameStore } from '../store/gameStore'
import type { PlayerId } from '../domain/types'
import { isViewpointSimpleVote } from '../domain/viewpoint'
import { LabeledToggle, SettingRow } from './SettingRow'
import { ViewpointWinnerButtons } from './ViewpointWinnerButtons'

// 投票画面の上に出す欄（プレイヤー目線の記録モード）。
//  ・投票の記録のしかたを選ぶ：処刑者だけを記録する／票も1つずつ記録する（GMと同じ投票ボード）。
//  ・処刑者だけのときは、GMが発表した処刑者（または処刑なし）を選んで記録する。
export function ViewpointVotePanel() {
  const game = useGameStore((s) => s.game)
  const setViewpointDetailedVote = useGameStore((s) => s.setViewpointDetailedVote)
  const recordViewpointExecution = useGameStore((s) => s.recordViewpointExecution)
  const finishGame = useGameStore((s) => s.finishGame)
  const [picked, setPicked] = useState<PlayerId | null>(null)

  if (!game.meta.viewpoint) return null
  const simple = isViewpointSimpleVote(game)
  const rounds = game.voteRounds.filter((r) => r.day === game.day)
  const latest = rounds[rounds.length - 1]
  // 今日の処刑がもう決まっているか（最後のラウンドが確定済み）。
  const decided = !!latest?.resolved
  const alive = game.players.filter((p) => p.alive)
  const nameOf = (id: PlayerId) => game.players.find((p) => p.id === id)?.displayName ?? ''

  return (
    <section className="card">
      <h2>{game.day}日目 投票（プレイヤー目線）</h2>
      <SettingRow label="投票の記録">
        <LabeledToggle off="処刑者だけ" on="票も記録" checked={!simple} onChange={(on) => setViewpointDetailedVote(on)} />
      </SettingRow>

      {decided ? (
        <>
          <p>
            処刑：<b>{latest.executedId ? nameOf(latest.executedId) : 'なし'}</b>
            {latest.executionOnly && <span className="hint">（処刑者だけを記録。直すときは「1つ戻る」）</span>}
          </p>
          {/* 処刑で決着したとき：GMが発表した勝敗で終了する（夜へは進まない）。 */}
          {!game.finished && <ViewpointWinnerButtons label="処刑で勝敗が決まったとき：" onFinish={finishGame} />}
        </>
      ) : (
        simple && (
          <>
            <p className="hint">GMが発表した処刑者を選んで記録します（票は記録しません）。</p>
            <div className="chip-row">
              {alive.map((p) => {
                const on = picked === p.id
                return (
                  <button
                    key={p.id}
                    className={`member-chip${on ? ' on' : ''}`}
                    aria-pressed={on}
                    onClick={() => setPicked(on ? null : p.id)}
                  >
                    {p.displayName}
                  </button>
                )
              })}
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button
                onClick={() => {
                  recordViewpointExecution(picked)
                  setPicked(null)
                }}
              >
                {picked ? `${nameOf(picked)} の処刑を記録する` : '処刑なしで記録する'}
              </button>
            </div>
          </>
        )
      )}
    </section>
  )
}
