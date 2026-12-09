import { useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { DEFAULT_ROLE_NAMES, type PlayerId, type RoleKey } from '../domain/types'
import { viewpointNoteKind, viewpointSelf, type ViewpointJudge, type ViewpointNote, type ViewpointNoteKind } from '../domain/viewpoint'
import { ROLE_COLORS } from '../domain/roleColors'
import { formatWolfResult } from '../domain/resultLabel'
import { ViewpointWinnerButtons } from './ViewpointWinnerButtons'

const NOTE_LABELS: Record<ViewpointNoteKind, string> = {
  wolf: '襲撃先',
  seer: '予言先',
  medium: '霊媒の対象',
  guard: '護衛先',
}

// 夜の画面（プレイヤー目線の記録モード）。
//  ・自分の役職の行動（襲撃先・予言先・護衛先）をメモとして残す。
//  ・予言者・霊媒師は、GMから受け取った結果（人狼か人間か）も記入できる。
//  ・朝にGMが発表した、夜に死亡した人を選んで、翌日へ進む。
export function ViewpointNightScreen({ onNextDay }: { onNextDay?: () => void }) {
  const game = useGameStore((s) => s.game)
  const setViewpointNote = useGameStore((s) => s.setViewpointNote)
  const setViewpointNoteResult = useGameStore((s) => s.setViewpointNoteResult)
  const finishViewpointNight = useGameStore((s) => s.finishViewpointNight)
  const finishViewpointNightWithWinner = useGameStore((s) => s.finishViewpointNightWithWinner)
  const [dead, setDead] = useState<PlayerId[]>([])

  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const self = viewpointSelf(game)
  const kind = self?.alive ? viewpointNoteKind(self.actualRole) : null
  const alive = game.players.filter((p) => p.alive)
  const nameOf = (id: PlayerId) => game.players.find((p) => p.id === id)?.displayName ?? ''
  const note = (k: ViewpointNoteKind) => (game.viewpointNotes ?? []).find((n) => n.day === game.day && n.kind === k)

  // 行動の対象の候補。人狼は仲間の人狼（分かっている人）を、予言者・狩人は自分を選べない。
  const candidates = alive.filter((p) => p.id !== self?.id && !(kind === 'wolf' && p.actualRole === 'wolf'))
  // 霊媒の対象は、その日の処刑者（選ぶ必要はない）。
  const executedToday = [...game.voteRounds].reverse().find((r) => r.day === game.day && r.resolved && r.executedId)?.executedId
  const pastNotes = (game.viewpointNotes ?? []).filter((n) => n.day < game.day).sort((a, b) => a.day - b.day)
  const judgeLabel = (j: ViewpointJudge) => formatWolfResult(j, game.meta.resultLabelStyle)
  const resultText = (n: ViewpointNote) => (n.judge ? `（${judgeLabel(n.judge)}）` : '')
  const seerNote = note('seer')
  const mediumNote = note('medium')

  // GMから受け取った結果（人狼／人間）のボタン。押した結果をもう一度押すと消す。
  const judgeButtons = (k: 'seer' | 'medium', targetId: PlayerId, current: ViewpointJudge | undefined) => (
    <div className="row">
      結果（{nameOf(targetId)}）
      {(['wolf', 'not-wolf'] as const).map((j) => {
        const on = current === j
        return (
          <button
            key={j}
            className={`viewpoint-role${on ? ' on' : ''}`}
            style={{ ['--role-color' as string]: j === 'wolf' ? ROLE_COLORS.wolf : ROLE_COLORS.villager }}
            aria-pressed={on}
            onClick={() => setViewpointNoteResult(game.day, k, targetId, on ? null : j)}
          >
            {judgeLabel(j)}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="screen">
      <section className="card">
        <h2>{game.day}日目 夜（プレイヤー目線）</h2>
        <p className="hint">
          自分（{self?.displayName ?? '未選択'}・{self?.actualRole ? roleName(self.actualRole) : '役職未選択'}）の行動と、GMから受け取った結果をメモし、
          朝にGMが発表した死亡者を入力して翌日へ進みます。昼に公表した結果は、これまでどおりCOボードで記録します。
        </p>
        {!self?.alive && <p className="hint">自分は死亡しているので、夜の行動はありません。</p>}
        {kind === 'medium' ? (
          <>
            <p>
              {NOTE_LABELS.medium}：{executedToday ? <b>{nameOf(executedToday)}</b> : '今日の処刑者はいません'}
            </p>
            {executedToday &&
              judgeButtons('medium', executedToday, mediumNote?.targetId === executedToday ? mediumNote.judge : undefined)}
          </>
        ) : (
          kind && (
            <label className="row">
              自分の{NOTE_LABELS[kind]}（メモ）
              <select value={note(kind)?.targetId ?? ''} onChange={(e) => setViewpointNote(game.day, kind, e.target.value || null)}>
                <option value="">（未選択）</option>
                {candidates.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            </label>
          )
        )}
        {kind === 'seer' && seerNote && judgeButtons('seer', seerNote.targetId, seerNote.judge)}
        {(pastNotes.length > 0 || (kind === 'seer' && game.day1WhiteNotice)) && (
          <p className="hint">
            これまでのメモ：
            {[
              ...(kind === 'seer' && game.day1WhiteNotice ? [`初日白 ${nameOf(game.day1WhiteNotice)}（${judgeLabel('not-wolf')}）`] : []),
              ...pastNotes.map((n) => `${n.day}日目 ${NOTE_LABELS[n.kind]} ${nameOf(n.targetId)}${resultText(n)}`),
            ].join('／')}
          </p>
        )}
      </section>

      <section className="card">
        <h2>朝の発表</h2>
        <p className="hint">夜に死亡した人を選びます（いなければ選ばずに進みます）。</p>
        <div className="chip-row">
          {alive.map((p) => {
            const on = dead.includes(p.id)
            return (
              <button
                key={p.id}
                className={`member-chip${on ? ' on' : ''}`}
                aria-pressed={on}
                onClick={() => setDead((d) => (on ? d.filter((x) => x !== p.id) : [...d, p.id]))}
              >
                {p.displayName}
              </button>
            )
          })}
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button
            onClick={() => {
              finishViewpointNight(dead)
              setDead([])
              onNextDay?.()
            }}
          >
            {dead.length > 0 ? `${dead.map(nameOf).join('・')} の死亡を記録して` : '死亡者なしで'}
            {game.day + 1}日目へ進む
          </button>
        </div>
        {/* 襲撃などで決着したとき：選んだ死亡者を記録して、GMが発表した勝敗で終了する（翌日へは進まない）。 */}
        <ViewpointWinnerButtons
          label={`${dead.length > 0 ? `${dead.map(nameOf).join('・')} の死亡を記録して` : ''}勝敗が決まったとき：`}
          onFinish={(winner) => {
            finishViewpointNightWithWinner(dead, winner)
            setDead([])
          }}
        />
      </section>
    </div>
  )
}
