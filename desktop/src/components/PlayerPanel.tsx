import { useGameStore } from '@app/store/gameStore'
import { PlayerName } from '@app/components/PlayerName'
import { SeerMarks } from '@app/components/SeerMarks'
import { CoBoard } from '@app/components/CoBoard'
import { ROLE_COLORS } from '@app/domain/roleColors'
import { DEFAULT_ROLE_NAMES, type Player, type RoleKey } from '@app/domain/types'
import { useState } from 'react'
import { comparePlayers, type PlayerSortMode } from '../playerOrder'

const SORT_OPTIONS: { key: PlayerSortMode; label: string }[] = [
  { key: 'seat', label: '番号順' },
  { key: 'role', label: '役職順' },
]

// 左の参加者一覧：席順に、実役職・CO・もらった予言結果・今日の投票先を1行ずつ並べる。
// 参加者に画面を見られるときのため、実役職は隠せる（hideRoles）。
export function PlayerPanel({ hideRoles, onToggleHideRoles }: { hideRoles: boolean; onToggleHideRoles: () => void }) {
  const game = useGameStore((s) => s.game)
  const [sortChoice, setSortChoice] = useState<PlayerSortMode>('seat')
  // 実役職を隠しているときに役職順で並べると役職が分かってしまうので、番号順に固定する。
  const sortMode: PlayerSortMode = hideRoles ? 'seat' : sortChoice
  const compare = comparePlayers(sortMode)
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const players = [...game.players].sort(compare)
  const alive = players.filter((p) => p.alive)

  // 今日の最新の投票ラウンド（投票の途中経過を見るため）。
  const todayRound = [...game.voteRounds].reverse().find((r) => r.day === game.day)
  const voteOf = (p: Player) => todayRound?.votes.find((v) => v.voterId === p.id)

  // その人の今有効なCO（いちばん新しいもの）。
  const activeCo = (p: Player) =>
    [...game.coRecords].reverse().find((c) => c.playerId === p.id && c.status === 'active')

  const aliveWolves = alive.filter((p) => p.actualRole === 'wolf').length
  // 昼（議論中）だけ、左の一覧でCO・結果を記録する。投票中のCOは投票画面で「何票目の後か」と一緒に記録する。
  const coMode = game.phase === 'day' && !game.finished

  return (
    <aside className="dt-panel dt-players">
      <div className="dt-panel-head">
        <h2>参加者</h2>
        <label className="dt-toggle" title="参加者に画面を見られるときに、実役職を隠します">
          <input type="checkbox" checked={hideRoles} onChange={onToggleHideRoles} />
          実役職を隠す
        </label>
      </div>
      <div className="dt-panel-sub">
        <p className="dt-summary">
          生存 {alive.length}/{players.length}
          {!hideRoles && game.phase !== 'setup' && <>　（うち{roleName('wolf')} {aliveWolves}）</>}
        </p>
        <div className="dt-sort" role="group" aria-label="並べ方">
          {SORT_OPTIONS.map((o) => (
            <button
              key={o.key}
              className={sortMode === o.key ? 'active' : ''}
              disabled={o.key === 'role' && hideRoles}
              title={o.key === 'role' && hideRoles ? '実役職を隠している間は使えません' : undefined}
              onClick={() => setSortChoice(o.key)}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      {coMode ? (
        // 昼は、この一覧がそのままCOボードになる（役職ラベル・白丸／黒丸をドラッグしてCO・結果を記録）。
        <CoBoard
          layout="seats"
          playerOrder={compare}
          flickCo
          hideTrueRoles={hideRoles}
          renderExtra={(p) =>
            !hideRoles && p.actualRole ? (
              <span className="dt-tag dt-tag-small" style={{ background: ROLE_COLORS[p.actualRole] }} title="実役職">
                {roleName(p.actualRole)}
              </span>
            ) : null
          }
        />
      ) : (
      <ol className="dt-player-list">
        {players.map((p) => {
          const co = activeCo(p)
          const vote = voteOf(p)
          const target = vote ? game.players.find((q) => q.id === vote.targetId) : undefined
          return (
            <li key={p.id} className={`dt-player${p.alive ? '' : ' dt-player-dead'}`}>
              <span className="dt-seat">{p.registrationOrder}</span>
              <span className="dt-player-main">
                <span className="dt-player-name">
                  <PlayerName player={p} />
                  <SeerMarks playerId={p.id} />
                </span>
                <span className="dt-player-tags">
                  {!hideRoles && p.actualRole && (
                    <span className="dt-tag" style={{ background: ROLE_COLORS[p.actualRole] }} title="実役職">
                      {roleName(p.actualRole)}
                    </span>
                  )}
                  {co && (
                    <span className="dt-tag dt-tag-co" style={{ borderColor: ROLE_COLORS[co.claimedRole] }} title="CO">
                      {roleName(co.claimedRole)}CO
                    </span>
                  )}
                  {target && <span className="dt-vote" title="今日の投票先">→ {target.displayName}</span>}
                </span>
              </span>
            </li>
          )
        })}
      </ol>
      )}
    </aside>
  )
}
