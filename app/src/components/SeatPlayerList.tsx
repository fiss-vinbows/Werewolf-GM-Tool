import type { ReactNode } from 'react'
import { useGameStore } from '../store/gameStore'
import { useUiStore } from '../store/uiStore'
import { comparePlayers, type PlayerSortMode } from '../domain/playerOrder'
import { PlayerName } from './PlayerName'
import { SeerMarks } from './SeerMarks'
import { ROLE_COLORS } from '../domain/roleColors'
import { DEFAULT_ROLE_NAMES, type Player, type RoleKey } from '../domain/types'
import { isShownAlive } from '../domain/visibility'
import './SeatPlayerList.css'

// ブラウザ版で、席順の一覧（昼のクイックCO表示・投票ボード・夜の一覧）に共通の「実役職の表示」と「並べ方」。
// 実役職を隠しているときに役職順で並べると役職が分かってしまうので、番号順に固定する。
export function useSeatView() {
  const game = useGameStore((s) => s.game)
  const showRoles = useUiStore((s) => s.coShowRoles)
  const sortModeRaw = useUiStore((s) => s.coSortMode)
  const sortMode: PlayerSortMode = showRoles ? sortModeRaw : 'seat'
  const players = [...game.players].sort(comparePlayers(sortMode))
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  // 名前の左に出す実役職の札（役職が未確定の人は空けて、名前の位置を揃える）。
  const roleTag = (p: Player) =>
    showRoles ? (
      <span
        className={`dt-tag dt-role-tag${p.actualRole ? '' : ' dt-role-tag-empty'}`}
        style={p.actualRole ? { background: ROLE_COLORS[p.actualRole] } : undefined}
        title="実役職"
      >
        {p.actualRole ? roleName(p.actualRole) : '－'}
      </span>
    ) : null
  const showSeatNumbers = useUiStore((s) => s.seatNumbersInBrowser)
  return { showRoles, sortMode, players, roleTag, showSeatNumbers }
}

// 「実役職を表示」「番号を表示」のスイッチと「番号順／役職順」のボタン。
export function SeatViewControls() {
  const showRoles = useUiStore((s) => s.coShowRoles)
  const setShowRoles = useUiStore((s) => s.setCoShowRoles)
  const showSeatNumbers = useUiStore((s) => s.seatNumbersInBrowser)
  const setShowSeatNumbers = useUiStore((s) => s.setSeatNumbersInBrowser)
  const sortModeRaw = useUiStore((s) => s.coSortMode)
  const setSortMode = useUiStore((s) => s.setCoSortMode)
  const sortMode: PlayerSortMode = showRoles ? sortModeRaw : 'seat'
  return (
    <div className="co-view-controls">
      <label className="toggle-with-labels" style={{ flexDirection: 'row', whiteSpace: 'nowrap' }} title="参加者に画面を見られるときは消してください">
        <span className="toggle-switch">
          <input type="checkbox" checked={showRoles} onChange={(e) => setShowRoles(e.target.checked)} />
          <span className="toggle-slider" />
        </span>
        実役職を表示
      </label>
      <label className="toggle-with-labels" style={{ flexDirection: 'row', whiteSpace: 'nowrap' }} title="プレイヤー番号を表示する">
        <span className="toggle-switch">
          <input type="checkbox" checked={showSeatNumbers} onChange={(e) => setShowSeatNumbers(e.target.checked)} />
          <span className="toggle-slider" />
        </span>
        番号を表示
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
  )
}

// 参加者を1人1行で並べた一覧（デスクトップ版の左の参加者欄の、昼・投票以外のときの表示。
// ブラウザ版でも設定「夜の画面をデスクトップ版に合わせる」で夜の画面に出せる）。
// 1行に、実役職の札（renderLead）・名前・もらった予言結果・今COしている役職・今日の投票先を並べる。
// その夜に死亡した人は、昼フェイズに戻るまで暗くしない（isShownAlive）。
export function SeatPlayerList({
  players,
  showSeatNumbers,
  renderLead,
}: {
  // 並べ替え済みの全参加者。
  players: Player[]
  showSeatNumbers: boolean
  renderLead?: (p: Player) => ReactNode
}) {
  const game = useGameStore((s) => s.game)
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  // 今日の最新の投票ラウンド（投票の途中経過を見るため）。
  const todayRound = [...game.voteRounds].reverse().find((r) => r.day === game.day)
  const voteOf = (p: Player) => todayRound?.votes.find((v) => v.voterId === p.id)
  // その人の今有効なCO（いちばん新しいもの）。
  const activeCo = (p: Player) => [...game.coRecords].reverse().find((c) => c.playerId === p.id && c.status === 'active')

  return (
    <ol className="dt-player-list">
      {players.map((p) => {
        const co = activeCo(p)
        const vote = voteOf(p)
        const target = vote ? game.players.find((q) => q.id === vote.targetId) : undefined
        return (
          <li key={p.id} className={`dt-player${isShownAlive(game, p) ? '' : ' dt-player-dead'}`}>
            {showSeatNumbers && <span className="dt-seat">{p.registrationOrder}</span>}
            <span className="dt-player-main">
              {renderLead?.(p)}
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
                {target && (
                  <span className="dt-vote" title="今日の投票先">
                    → {target.displayName}
                  </span>
                )}
              </span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
