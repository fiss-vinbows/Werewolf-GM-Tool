import { useGameStore } from '../store/gameStore'
import {
  DEFAULT_ROLE_NAMES,
  roleConfirmOrderFor,
  hasFox,
  SUPPORTED_PLAYER_COUNTS,
  roleCountsFor,
  type RoleKey,
  type SupportedPlayerCount,
} from '../domain/types'
import { validateRoleAssignment } from '../domain/roleValidation'
import { RoleBoard } from './RoleBoard'
import { useRosterStore } from '../store/rosterStore'
import { emptySeatName, isEmptySeatName, type RosterMember } from '../domain/roster'
import { useState } from 'react'
import { WheelField } from './WheelField'
import { ViewpointSetup } from './ViewpointSetup'
import { LabeledToggle, SettingRow } from './SettingRow'

// 「未確認を村人にする」は、それより前の段階（人狼→妖狐→予言者→霊媒師→狩人→狂人）が
// すべて確定してから使えるようにする（役職確認順の途中で村人に丸められないようにする）。
const ROLES_BEFORE_VILLAGER: RoleKey[] = ['wolf', 'fox', 'seer', 'medium', 'bodyguard', 'madman']

// hideNameTable：表示名・AIの表を出さない（デスクトップ版。名前は参加者名簿、AIは名簿のAIの切り替えで決める）。
// allowViewpoint：GMとしての記録か、プレイヤー目線の記録かを選べるようにする（デスクトップ版）。
export function PlayersScreen({
  onRegistered,
  hideNameTable = false,
  allowViewpoint = false,
}: {
  onRegistered?: () => void
  hideNameTable?: boolean
  allowViewpoint?: boolean
}) {
  const game = useGameStore((s) => s.game)
  const setPlayerCount = useGameStore((s) => s.setPlayerCount)
  const setPlayerName = useGameStore((s) => s.setPlayerName)
  const setPlayerIsAi = useGameStore((s) => s.setPlayerIsAi)
  const setPlayerSeat = useGameStore((s) => s.setPlayerSeat)
  const clearPlayerSeats = useGameStore((s) => s.clearPlayerSeats)
  const [pickMessage, setPickMessage] = useState<string | null>(null)
  const [pendingClearSeats, setPendingClearSeats] = useState(false)
  const fillUnassignedAsVillager = useGameStore((s) => s.fillUnassignedAsVillager)
  const completeRegistration = useGameStore((s) => s.completeRegistration)
  const setViewpointMode = useGameStore((s) => s.setViewpointMode)
  const viewpoint = !!game.meta.viewpoint

  const rosterMembers = useRosterStore((s) => s.members)
  // 名簿からタップで選ぶときの候補（人間の出席者 → AI → 欠席者の順に表示）
  const rosterOptions = [...rosterMembers].sort(
    (a, b) => Number(b.present) - Number(a.present) || Number(!!a.isAi) - Number(!!b.isAi),
  )
  const humanCount = game.players.filter((p) => !p.isAi).length
  const filledCount = game.players.filter((p) => !isEmptySeatName(p.displayName)).length

  // 名簿のメンバーをタップ：席にいれば外し（空き席に戻す）、いなければ先頭の空き席に入れる。
  function toggleMember(m: RosterMember) {
    const seat = game.players.find((p) => p.displayName === m.name)
    if (seat) {
      setPlayerSeat(seat.id, { displayName: emptySeatName(seat.registrationOrder), isAi: false })
      setPickMessage(null)
      return
    }
    const empty = game.players.find((p) => isEmptySeatName(p.displayName))
    if (!empty) {
      setPickMessage(`空いている席がありません（${game.players.length}人登録済み）。誰かを外すか、参加人数を増やしてください。`)
      return
    }
    setPlayerSeat(empty.id, { displayName: m.name, isAi: !!m.isAi })
    setPickMessage(null)
  }

  const unassignedCount = game.players.filter((p) => !p.actualRole).length
  const validation = validateRoleAssignment(game.players)
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const roleCounts = roleCountsFor(game.players.length)
  const earlyStagesDone = ROLES_BEFORE_VILLAGER.every(
    (r) => game.players.filter((p) => p.actualRole === r).length >= roleCounts[r],
  )

  return (
    <div className="screen">
      {(allowViewpoint || viewpoint) && (
        <section className="card">
          <SettingRow
            label="記録のしかた"
            help="GMとして全員の役職を登録して記録するか、参加者の1人として自分に分かることだけを記録するかを選びます。プレイヤー目線では、ほかの人の役職は表示されず、夜は自分の行動のメモと朝の発表（夜の死亡者）を入力します。勝敗は自動で判定しないので「勝敗・終了」で入力してください。AIプレイヤーは使えません。切り替えると実役職の割り振りはやり直しになります。"
            helpId="players-viewpoint"
          >
            <LabeledToggle
              off="GMとして"
              on="プレイヤー目線"
              checked={viewpoint}
              onChange={(on) => game.phase === 'setup' && setViewpointMode(on)}
            />
          </SettingRow>
          {game.phase !== 'setup' && <p className="hint">記録のしかたは登録完了前だけ変えられます。</p>}
        </section>
      )}
      <section className="card">
        <h2>プレイヤー登録（{game.players.length}人）</h2>
        <p>
          現在の参加者数：<strong>{game.players.length}人</strong>（人間{humanCount}人・AI{game.players.length - humanCount}人）
        </p>
        {game.phase === 'setup' ? (
          <label>
            参加人数
            <WheelField
              value={game.meta.playerCount}
              options={SUPPORTED_PLAYER_COUNTS.map((c) => ({ value: c, label: String(c) }))}
              unit="人"
              title="参加人数"
              onCommit={(v) => v != null && setPlayerCount(v as SupportedPlayerCount)}
              fallback={
                <select
                  value={game.meta.playerCount}
                  onChange={(e) => setPlayerCount(Number(e.target.value) as SupportedPlayerCount)}
                  style={{ width: 140 }}
                >
                  {SUPPORTED_PLAYER_COUNTS.map((c) => (
                    <option key={c} value={c}>
                      {c}人{hasFox(c) ? '（妖狐）' : ''}
                    </option>
                  ))}
                </select>
              }
            />
          </label>
        ) : (
          <p className="hint">参加人数の変更は登録完了前のみ可能です。</p>
        )}
        <p className="hint">
          {game.players.length}人村の配役: {roleConfirmOrderFor(game.players.length).concat('villager').map((r) => `${roleName(r)}${roleCounts[r]}`).join('・')}
          {hasFox(game.players.length) && '（妖狐は人狼の襲撃で死なず、予言されると死亡する第三陣営。生き残れば妖狐の勝ち）'}
        </p>
        <p className="hint">
          役職確認順: {roleConfirmOrderFor(game.players.length).map((r) => roleName(r)).join(' → ')}
          　AI参加時は人間の役職確認前にAIの実役職を登録してください。
        </p>
        {game.phase === 'setup' && rosterOptions.length > 0 && (
          <div className="member-picker">
            <h3>
              名簿からタップで選ぶ（{filledCount}／{game.players.length}席）
            </h3>
            <div className="chip-row">
              {rosterOptions.map((m) => {
                const on = game.players.some((p) => p.displayName === m.name)
                return (
                  <button
                    key={m.id}
                    className={`member-chip${on ? ' on' : ''}${m.present ? '' : ' absent'}`}
                    aria-pressed={on}
                    onClick={() => toggleMember(m)}
                    title={m.present ? undefined : '参加者選出で欠席になっている人'}
                  >
                    {m.name}
                    {m.isAi && <span className="chip-ai">AI</span>}
                  </button>
                )
              })}
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              {pendingClearSeats ? (
                <>
                  <span>全員を席から外しますか？（実役職の割り振りはそのまま残ります）</span>
                  <button
                    onClick={() => {
                      clearPlayerSeats()
                      setPendingClearSeats(false)
                      setPickMessage(null)
                    }}
                  >
                    全員外す
                  </button>
                  <button onClick={() => setPendingClearSeats(false)}>やめる</button>
                </>
              ) : (
                <button disabled={filledCount === 0} onClick={() => setPendingClearSeats(true)}>
                  全員を外す
                </button>
              )}
            </div>
            <p className="hint">
              タップすると空いている席に入り、もう一度タップすると外れます。AIを選ぶとその席はAIになります。名簿は「参加者選出」タブで作れます。
            </p>
            {pickMessage && <p className="hint error">{pickMessage}</p>}
          </div>
        )}
        {!hideNameTable && (
        <table>
          <thead>
            <tr>
              <th>順</th>
              <th>表示名</th>
              <th>AI</th>
            </tr>
          </thead>
          <tbody>
            {game.players.map((p) => (
              <tr key={p.id}>
                <td>{p.registrationOrder}</td>
                <td>
                  <div className="row">
                    <input value={p.displayName} onChange={(e) => setPlayerName(p.id, e.target.value)} />
                  </div>
                </td>
                <td>
                  <label className="toggle-switch">
                    <input type="checkbox" checked={p.isAi} onChange={(e) => setPlayerIsAi(p.id, e.target.checked)} />
                    <span className="toggle-slider" />
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        )}
      </section>

      {viewpoint ? (
        game.phase === 'setup' && <ViewpointSetup onRegistered={onRegistered} />
      ) : (
      <section className="card">
        <h2>実役職の割り振り</h2>
        <RoleBoard />
        <div className="row" style={{ marginTop: 12 }}>
          <button disabled={unassignedCount === 0 || !earlyStagesDone} onClick={() => fillUnassignedAsVillager()}>
            未確認（{unassignedCount}人）を村人にする
          </button>
          {!earlyStagesDone && (
            <span className="hint">（{roleConfirmOrderFor(game.players.length).map((r) => roleName(r)).join('→')}の確定が終わるまで使えません）</span>
          )}
          <button
            disabled={!validation.valid}
            onClick={() => {
              if (completeRegistration()) onRegistered?.()
            }}
          >
            登録を完了して1日目へ進む
          </button>
        </div>
        <p className="hint">「登録を完了して1日目へ進む」を押すと、未確認は自動的に村人として登録され、1日目に移行します。</p>
        <p className="hint">
          初日白（{roleName('seer')}の枠の右側）は、人狼{hasFox(game.players.length) && `・${roleName('fox')}`}以外の1人としてGMから{roleName('seer')}へ口頭で伝えてください。
          手動選択にしている場合は、そこで対象を選びます（設定タブで切り替え）。
        </p>
        {!validation.valid && (
          <p className="hint error">
            人数が仕様と一致していません（未確認は村人扱いで計算）：
            {validation.issues.map((issue) => issue.replace(/^(\w+):/, (_m, r: string) => `${roleName(r as RoleKey)}:`)).join('　')}
          </p>
        )}
      </section>
      )}
    </div>
  )
}
