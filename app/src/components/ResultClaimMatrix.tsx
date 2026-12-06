import { useGameStore } from '../store/gameStore'
import { ROLE_COLORS } from '../domain/roleColors'
import { DEFAULT_ROLE_NAMES, type PlayerId, type ResultClaim, type ResultClaimKind, type RoleKey } from '../domain/types'
import { formatWolfResult } from '../domain/resultLabel'
import { canSpeak } from '../domain/speech'

// 公表結果の履歴を、結果を出した人ごとの表にする（デスクトップ版の昼の画面）。
//  行：結果を出した人（名前とCOした役職）
//  列：1日目・2日目…（その人が出した何番目の結果か。1日目は初日白）
//  ます：対象の人と結果（予言・霊媒は白／黒、狩人は○／G）。訂正した結果は打ち消し線で残す。
export function ResultClaimMatrix() {
  const game = useGameStore((s) => s.game)
  const retractResultClaim = useGameStore((s) => s.retractResultClaim)
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const kindRole = (kind: ResultClaimKind): RoleKey => (kind === 'guard' ? 'bodyguard' : kind)
  const nameOf = (id: PlayerId) => game.players.find((p) => p.id === id)?.displayName ?? '？'

  // 結果を出した人と種類（予言・霊媒・護衛）ごとにまとめる。役職を乗り換えた人は種類ごとに別の行にする。
  const rows = new Map<string, { speakerId: PlayerId; kind: ResultClaimKind; first: number; byDay: Map<number, ResultClaim[]> }>()
  for (const c of [...game.resultClaims].sort((a, b) => a.eventOrder - b.eventOrder)) {
    const key = `${c.speakerId}:${c.kind}`
    let row = rows.get(key)
    if (!row) {
      row = { speakerId: c.speakerId, kind: c.kind, first: c.eventOrder, byDay: new Map() }
      rows.set(key, row)
    }
    row.byDay.set(c.targetDay, [...(row.byDay.get(c.targetDay) ?? []), c])
  }
  const list = [...rows.values()].sort((a, b) => a.first - b.first)
  const maxDay = Math.max(0, ...game.resultClaims.map((c) => c.targetDay))
  const days = Array.from({ length: maxDay }, (_, i) => i + 1)

  if (list.length === 0) return <p className="hint">まだ結果は公表されていません。</p>

  const resultText = (c: ResultClaim) =>
    c.result === 'guarded' ? '○' : c.result === 'guard-success' ? 'G' : formatWolfResult(c.result, 'black-white')

  return (
    <div className="table-scroll">
      <table className="claim-matrix">
        <thead>
          <tr>
            <th>CO者</th>
            {days.map((d) => (
              <th key={d}>{d}日目</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((row) => {
            const role = kindRole(row.kind)
            const speakable = canSpeak(game, row.speakerId)
            return (
              <tr key={`${row.speakerId}:${row.kind}`}>
                <th className="claim-matrix-speaker">
                  {nameOf(row.speakerId)}
                  <span className="co-label" style={{ ['--co-color' as string]: ROLE_COLORS[role] }}>
                    {roleName(role)}
                  </span>
                </th>
                {days.map((d) => (
                  <td key={d}>
                    {(row.byDay.get(d) ?? []).map((c) => (
                      <div key={c.id} className={`claim-matrix-cell${c.retracted ? ' retracted' : ''}`}>
                        <span>
                          {nameOf(c.targetId)}：
                          <b className={c.result === 'wolf' ? 'claim-wolf' : undefined}>{resultText(c)}</b>
                        </span>
                        {!c.retracted && speakable && (
                          <button className="claim-matrix-retract" title="この結果を訂正（取り消し）する" onClick={() => retractResultClaim(c.id)}>
                            訂正
                          </button>
                        )}
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
