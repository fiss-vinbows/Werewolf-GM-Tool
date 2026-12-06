import { useGameStore } from '../store/gameStore'
import { ROLE_COLORS } from '../domain/roleColors'
import { DEFAULT_ROLE_NAMES, type RoleKey } from '../domain/types'
import { formatWolfResult } from '../domain/resultLabel'

// 夜の画面の「予言・霊媒結果の履歴」を、公表結果の履歴（ResultClaimMatrix）と同じ見た目の表にする（デスクトップ版）。
//  行：本物の予言者・霊媒師（名前と役職）
//  列：初日（初日白）、1日目・2日目…（その日の夜の結果）
//  ます：対象の人と結果（白／黒）。対象がいなかった夜は「対象なし」。
export function NightResultMatrix() {
  const game = useGameStore((s) => s.game)
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const nameOf = (id: string) => game.players.find((p) => p.id === id)?.displayName ?? '？'
  const holder = (role: RoleKey) => game.players.find((p) => p.actualRole === role)

  const records = [...game.nightRecords]
    .filter((n) => n.seer || n.seerSkipped || n.medium || n.mediumSkipped)
    .sort((a, b) => a.day - b.day)
  if (!game.day1WhiteNotice && records.length === 0) return <p className="hint">まだ結果はありません。</p>

  const maxDay = Math.max(0, ...records.map((n) => n.day))
  const days = Array.from({ length: maxDay }, (_, i) => i + 1)
  const byDay = new Map(records.map((n) => [n.day, n]))

  const cell = (r: { targetId: string; result: 'wolf' | 'not-wolf' } | null | undefined, skipped: boolean) => {
    if (r)
      return (
        <div className="claim-matrix-cell">
          <span>
            {nameOf(r.targetId)}：<b className={r.result === 'wolf' ? 'claim-wolf' : undefined}>{formatWolfResult(r.result, 'black-white')}</b>
          </span>
        </div>
      )
    if (skipped) return <span className="hint">対象なし</span>
    return null
  }

  const speaker = (role: RoleKey) => (
    <th className="claim-matrix-speaker">
      {holder(role)?.displayName ?? ''}
      <span className="co-label" style={{ ['--co-color' as string]: ROLE_COLORS[role] }}>
        {roleName(role)}
      </span>
    </th>
  )

  return (
    <div className="table-scroll">
      <table className="claim-matrix">
        <thead>
          <tr>
            <th>役職</th>
            <th>初日</th>
            {days.map((d) => (
              <th key={d}>{d}日目</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {speaker('seer')}
            <td>{game.day1WhiteNotice && cell({ targetId: game.day1WhiteNotice, result: 'not-wolf' }, false)}</td>
            {days.map((d) => (
              <td key={d}>{cell(byDay.get(d)?.seer, !!byDay.get(d)?.seerSkipped)}</td>
            ))}
          </tr>
          <tr>
            {speaker('medium')}
            <td />
            {days.map((d) => (
              <td key={d}>{cell(byDay.get(d)?.medium, !!byDay.get(d)?.mediumSkipped)}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  )
}
