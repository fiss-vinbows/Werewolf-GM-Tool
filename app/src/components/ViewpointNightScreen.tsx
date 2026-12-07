import { useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { DEFAULT_ROLE_NAMES, type PlayerId, type RoleKey } from '../domain/types'
import { viewpointNoteKind, viewpointSelf, type ViewpointNoteKind } from '../domain/viewpoint'

const NOTE_LABELS: Record<ViewpointNoteKind, string> = {
  wolf: '襲撃先',
  seer: '予言先',
  medium: '霊媒の対象',
  guard: '護衛先',
}

// 夜の画面（プレイヤー目線の記録モード）。
//  ・自分の役職の行動（襲撃先・予言先・護衛先）をメモとして残す。結果は持たない（公表したものだけを昼に記録する）。
//  ・朝にGMが発表した、夜に死亡した人を選んで、翌日へ進む。
export function ViewpointNightScreen({ onNextDay }: { onNextDay?: () => void }) {
  const game = useGameStore((s) => s.game)
  const setViewpointNote = useGameStore((s) => s.setViewpointNote)
  const finishViewpointNight = useGameStore((s) => s.finishViewpointNight)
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

  return (
    <div className="screen">
      <section className="card">
        <h2>{game.day}日目 夜（プレイヤー目線）</h2>
        <p className="hint">
          自分（{self?.displayName ?? '未選択'}・{self?.actualRole ? roleName(self.actualRole) : '役職未選択'}）の行動をメモし、朝にGMが発表した死亡者を入力して翌日へ進みます。
          能力の結果は、昼に公表したもの（COボードで開示したもの）だけを記録します。
        </p>
        {!self?.alive && <p className="hint">自分は死亡しているので、夜の行動はありません。</p>}
        {kind === 'medium' ? (
          <p>
            {NOTE_LABELS.medium}：{executedToday ? <b>{nameOf(executedToday)}</b> : '今日の処刑者はいません'}
          </p>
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
        {pastNotes.length > 0 && (
          <p className="hint">
            これまでのメモ：
            {pastNotes.map((n) => `${n.day}日目 ${NOTE_LABELS[n.kind]} ${nameOf(n.targetId)}`).join('／')}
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
      </section>
    </div>
  )
}
