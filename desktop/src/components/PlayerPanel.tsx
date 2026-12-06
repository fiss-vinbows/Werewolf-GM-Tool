import { useGameStore } from '@app/store/gameStore'
import { PlayerName } from '@app/components/PlayerName'
import { SeerMarks } from '@app/components/SeerMarks'
import { CoBoard } from '@app/components/CoBoard'
import { ROLE_COLORS } from '@app/domain/roleColors'
import { DEFAULT_ROLE_NAMES, type Player, type RoleKey } from '@app/domain/types'
import { isShownAlive } from '@app/domain/visibility'
import { comparePlayers, type PlayerSortMode } from '../playerOrder'
import { useDesktopUiStore } from '../desktopUiStore'
import { ToggleSwitch } from './ToggleSwitch'
import { VoteBoard } from './VoteBoard'

const SORT_OPTIONS: { key: PlayerSortMode; label: string }[] = [
  { key: 'seat', label: '番号順' },
  { key: 'role', label: '役職順' },
]

// 左の参加者一覧：1人1行で、実役職（名前の左）・名前・CO・もらった予言結果・今日の投票先を並べる。
// 実役職とプレイヤー番号は、上のスイッチで表示・非表示を切り替えられる（参加者に画面を見られるとき用）。
export function PlayerPanel() {
  const game = useGameStore((s) => s.game)
  const ui = useDesktopUiStore()
  const hideRoles = !ui.showRoles
  // 実役職を隠しているときに役職順で並べると役職が分かってしまうので、番号順に固定する。
  const sortMode: PlayerSortMode = hideRoles ? 'seat' : ui.sortMode
  const compare = comparePlayers(sortMode)
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const players = [...game.players].sort(compare)
  // その夜に死亡した人は、昼フェイズに戻るまで生存者として見せる（狩人の護衛の成否に関係なく暗くしない）。
  const shownAlive = (p: Player) => isShownAlive(game, p)
  const alive = players.filter(shownAlive)

  // 今日の最新の投票ラウンド（投票の途中経過を見るため）。
  const todayRound = [...game.voteRounds].reverse().find((r) => r.day === game.day)
  const voteOf = (p: Player) => todayRound?.votes.find((v) => v.voterId === p.id)

  // その人の今有効なCO（いちばん新しいもの）。
  const activeCo = (p: Player) =>
    [...game.coRecords].reverse().find((c) => c.playerId === p.id && c.status === 'active')

  const aliveWolves = alive.filter((p) => p.actualRole === 'wolf').length
  // 昼（議論中）だけ、左の一覧でCO・結果を記録する。投票中のCOは投票画面で「何票目の後か」と一緒に記録する。
  const coMode = game.phase === 'day' && !game.finished
  // 投票中は、同じ名簿を左右に並べた投票ボードになる（左の「投票」ボタンを右の投票先へドラッグ）。
  const voteRound = (game.phase === 'vote' || game.phase === 'execution') && !game.finished ? todayRound : undefined

  // 名前の左に出す実役職の札。役職が未確定の人は空けて、名前の位置を揃える。
  const roleTag = (p: Player) =>
    hideRoles ? null : (
      <span
        className={`dt-tag dt-role-tag${p.actualRole ? '' : ' dt-role-tag-empty'}`}
        style={p.actualRole ? { background: ROLE_COLORS[p.actualRole] } : undefined}
        title="実役職"
      >
        {p.actualRole ? roleName(p.actualRole) : '－'}
      </span>
    )

  return (
    <aside className="dt-panel dt-players">
      <div className="dt-panel-head">
        <h2>参加者</h2>
        <div className="dt-switches">
          <ToggleSwitch
            label="実役職"
            checked={ui.showRoles}
            onChange={ui.setShowRoles}
            title="参加者に画面を見られるときは消してください（判定の丸の縁の色も灰色になります）"
          />
          <ToggleSwitch label="番号" checked={ui.showSeatNumbers} onChange={ui.setShowSeatNumbers} title="プレイヤー番号を表示する" />
        </div>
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
              title={o.key === 'role' && hideRoles ? '実役職を消している間は使えません' : undefined}
              onClick={() => ui.setSortMode(o.key)}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      {coMode ? (
        // 昼は、この一覧がそのままCOボードになる（役職ラベル・白丸／黒丸のドラッグ、クイックCOで記録）。
        <CoBoard
          layout="seats"
          playerOrder={compare}
          showSeatNumbers={ui.showSeatNumbers}
          flickCo
          showCoLabel
          quickMedium
          hideTrueRoles={hideRoles}
          renderLead={roleTag}
        />
      ) : voteRound ? (
        <VoteBoard
          round={voteRound}
          players={players}
          showSeatNumbers={ui.showSeatNumbers}
          hideTrueRoles={hideRoles}
          renderLead={roleTag}
        />
      ) : (
        <ol className="dt-player-list">
          {players.map((p) => {
            const co = activeCo(p)
            const vote = voteOf(p)
            const target = vote ? game.players.find((q) => q.id === vote.targetId) : undefined
            return (
              <li key={p.id} className={`dt-player${shownAlive(p) ? '' : ' dt-player-dead'}`}>
                {ui.showSeatNumbers && <span className="dt-seat">{p.registrationOrder}</span>}
                <span className="dt-player-main">
                  {roleTag(p)}
                  <span className="dt-player-name">
                    <PlayerName player={p} />
                    <SeerMarks playerId={p.id} />
                  </span>
                  <span className="dt-player-tags">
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
