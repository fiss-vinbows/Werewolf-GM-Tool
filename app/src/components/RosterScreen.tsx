import { useState } from 'react'
import { useRosterStore } from '../store/rosterStore'
import { useGameStore } from '../store/gameStore'
import { WheelField } from './WheelField'
import { numberOptions } from './wheelOptions'
import { parseNames, ruleOfGame } from '../domain/roster'
import { SUPPORTED_PLAYER_COUNTS, hasFox, type SupportedPlayerCount } from '../domain/types'
import { downloadTextFile } from '../domain/export'

const GAME_COUNT_OPTIONS = numberOptions(1, 20)

// 村の人数の表示名（15人村は妖狐あり）。
const villageLabel = (count: number) => `${count}人村${hasFox(count) ? '（妖狐）' : ''}`

// 参加者選出：13〜14人を超える参加者から、複数戦でまんべんなく参加できるように各試合の参加者を選ぶ。
export function RosterScreen({ onApplied }: { onApplied?: () => void }) {
  const r = useRosterStore()
  const game = useGameStore((s) => s.game)
  const applyParticipants = useGameStore((s) => s.applyParticipants)
  const [text, setText] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  // 削除の画面内二段階確認（PWA環境ではwindow.confirm()が機能しないことがあるため）
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [pendingClear, setPendingClear] = useState(false)
  // 一括削除用のチェック
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [pendingBulk, setPendingBulk] = useState(false)
  // いつものメンバー（保存した名簿）の選択・保存名・削除確認・結果の表示
  const [listId, setListId] = useState('')
  const [listName, setListName] = useState('')
  const [pendingListDelete, setPendingListDelete] = useState<string | null>(null)
  const [listMessage, setListMessage] = useState<string | null>(null)
  // 未選択や削除済みのときは先頭の保存名簿を選んでいる扱いにする。
  const currentListId = r.savedLists.some((l) => l.id === listId) ? listId : (r.savedLists[0]?.id ?? '')
  const selectedIds = r.members.filter((m) => selected.has(m.id)).map((m) => m.id)
  const allSelected = r.members.length > 0 && selectedIds.length === r.members.length
  const toggleSelect = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // 名簿にAIがいれば名簿のAI（出席中）を、いなければ従来どおりプレイヤー登録のAI席を数える。
  const rosterHasAi = r.members.some((m) => m.isAi)
  const aiCount = rosterHasAi ? r.members.filter((m) => m.isAi && m.present).length : game.players.filter((p) => p.isAi).length
  const presentCount = r.members.filter((m) => m.present && !m.isAi).length
  const isAiMember = (id: string) => !!r.members.find((m) => m.id === id)?.isAi
  // 名簿でAIを切り替えたら、準備中（登録完了前）の試合でその人が座っている席も同じように切り替える。
  const setPlayerIsAi = useGameStore((s) => s.setPlayerIsAi)
  function setMemberAi(id: string, isAi: boolean) {
    const m = r.members.find((x) => x.id === id)
    r.setMemberAi(id, isAi)
    if (!m || game.phase !== 'setup') return
    const seat = game.players.find((p) => p.displayName === m.name)
    if (seat && seat.isAi !== isAi) setPlayerIsAi(seat.id, isAi)
  }
  const games = [...r.games].sort((a, b) => a.index - b.index)
  const countFor = (id: string, status?: 'played' | 'planned') =>
    games.filter((g) => (!status || g.status === status) && g.participantIds.includes(id)).length
  const nameOf = (id: string) => r.members.find((m) => m.id === id)?.name ?? '（削除済み）'

  // 試合ごとの参加者表：押した升目を切り替え、そのままドラッグでなぞった升目も同じ状態（参加／不参加）にそろえる。
  // マウス・タッチの両方で使えるよう、pointermove ごとに指の下の升目を調べる。
  function startPaint(e: React.PointerEvent, gameId: string, memberId: string, wasOn: boolean) {
    e.preventDefault()
    const on = !wasOn
    const done = new Set<string>()
    const paint = (gid: string, mid: string) => {
      const key = `${gid}/${mid}`
      if (done.has(key)) return
      done.add(key)
      r.setParticipant(gid, mid, on)
    }
    paint(gameId, memberId)
    const handleMove = (ev: PointerEvent) => {
      const cell = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest('[data-rostercell]') as HTMLElement | null
      if (!cell) return
      const [gid, mid] = cell.dataset.rostercell!.split('/')
      paint(gid, mid)
    }
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      window.removeEventListener('pointercancel', handleUp)
    }
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    window.addEventListener('pointercancel', handleUp)
  }

  // 試合ごとのルール（村の人数・妖狐を人間に数えるか）。未実施の試合は変更でき、終了済みの試合は表示だけ。
  function renderRule(g: (typeof games)[number]) {
    const rule = ruleOfGame(g, r.defaultRule)
    const label = `${villageLabel(rule.playerCount)}${hasFox(rule.playerCount) ? `・妖狐${rule.foxCountsAsHuman ? '=人間' : '≠人間'}` : ''}`
    const total = rosterHasAi ? g.participantIds.length : g.participantIds.length + aiCount
    const mismatch = total !== rule.playerCount
    return (
      <div className="roster-rule">
        {g.status === 'planned' ? (
          <>
            <select
              value={rule.playerCount}
              onChange={(e) => r.setGameRule(g.id, { playerCount: Number(e.target.value) as SupportedPlayerCount })}
              aria-label={`${g.index}戦目の村の人数`}
            >
              {SUPPORTED_PLAYER_COUNTS.map((c) => (
                <option key={c} value={c}>
                  {villageLabel(c)}
                </option>
              ))}
            </select>
            {hasFox(rule.playerCount) && (
              <label className="toggle-with-labels hint" style={{ display: 'flex', flexDirection: 'row', marginTop: 4, whiteSpace: 'nowrap' }} title="妖狐を人間の人数に数えるか（人狼陣営の勝利条件）">
                妖狐=人間
                <span className="toggle-switch">
                  <input
                    type="checkbox"
                    aria-label={`${g.index}戦目：妖狐を人間に数える`}
                    checked={rule.foxCountsAsHuman}
                    onChange={(e) => r.setGameRule(g.id, { foxCountsAsHuman: e.target.checked })}
                  />
                  <span className="toggle-slider" />
                </span>
                {rule.foxCountsAsHuman ? '数える' : '数えない'}
              </label>
            )}
          </>
        ) : (
          <div className="hint">{label}</div>
        )}
        {g.status === 'planned' && mismatch && <div className="hint error">ルールは{rule.playerCount}人（参加者{total}人）</div>}
      </div>
    )
  }

  function apply(gameId: string) {
    const g = games.find((x) => x.id === gameId)!
    const rule = ruleOfGame(g, r.defaultRule)
    // 参加者数（AIを含む）が、この試合のルールの村の人数と合うか確かめる。
    const total = rosterHasAi ? g.participantIds.length : g.participantIds.length + aiCount
    if (total !== rule.playerCount) {
      setMessage(`人数が合いません（参加者${total}人${rosterHasAi ? '（AIを含む）' : aiCount > 0 ? `（AI${aiCount}人を含む）` : ''}ですが、${g.index}戦目のルールは${villageLabel(rule.playerCount)}で${rule.playerCount}人が必要です）。`)
      return
    }
    const ok = applyParticipants(
      g.participantIds.map((id) => ({ name: nameOf(id), isAi: isAiMember(id) })),
      rosterHasAi,
      { foxCountsAsHuman: rule.foxCountsAsHuman },
    )
    if (ok) {
      setMessage(`${g.index}戦目の参加者とルール（${villageLabel(rule.playerCount)}${hasFox(rule.playerCount) ? `・妖狐を人間に${rule.foxCountsAsHuman ? '数える' : '数えない'}` : ''}）をプレイヤー登録に反映しました。`)
      onApplied?.()
    } else {
      setMessage(
        game.phase !== 'setup'
          ? 'ゲーム進行中は反映できません。「保存・終了」タブで新規ゲームを始めてから反映してください。'
          : rosterHasAi
            ? `人数が合いません（参加者${g.participantIds.length}人（AIを含む）は11・13・14・15人のいずれかである必要があります）。`
            : `人数が合いません（参加者${g.participantIds.length}人＋AI${aiCount}人は11・13・14・15人のいずれかである必要があります）。`,
      )
    }
  }

  return (
    <div className="screen">
      <section className="card">
        <h2>
          参加者名簿（{r.members.length - (rosterHasAi ? r.members.filter((m) => m.isAi).length : 0)}人・出席{presentCount}人{rosterHasAi ? `・AI${aiCount}人` : ''}）
        </h2>
        <p>
          現在の参加者数：<strong>出席{presentCount}人</strong>（名簿{r.members.filter((m) => !m.isAi).length}人・欠席
          {r.members.filter((m) => !m.isAi && !m.present).length}人）{rosterHasAi && <>＋AI{aiCount}人</>}
        </p>
        <p className="hint">名前を改行またはカンマ区切りで入力して追加します。欠席・途中退出の人は「出席」を外してください。名簿はゲーム記録とは別に保存され、新規ゲームでも消えません。
          「AIを追加」でAIプレイヤーを名簿に入れられます。出席にしているAIは毎試合参加します（試合ごとの表で外すこともできます）。</p>

        <div className="saved-lists">
          <h3>いつものメンバー</h3>
          {r.savedLists.length > 0 ? (
            <div className="row">
              <select value={currentListId} onChange={(e) => setListId(e.target.value)} aria-label="保存したメンバー">
                {r.savedLists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}（{l.names.length}人）
                  </option>
                ))}
              </select>
              <button
                onClick={() => {
                  const list = r.savedLists.find((l) => l.id === currentListId)
                  if (!list) return
                  const { added, existing } = r.loadList(list.id)
                  setListMessage(`「${list.name}」を読み込みました（追加${added}人${existing > 0 ? `・名簿にいた${existing}人は出席に` : ''}）。`)
                }}
              >
                名簿に読み込む
              </button>
              {pendingListDelete === currentListId ? (
                <>
                  <button
                    onClick={() => {
                      r.removeList(currentListId)
                      setPendingListDelete(null)
                      setListId('')
                    }}
                  >
                    本当に削除
                  </button>
                  <button onClick={() => setPendingListDelete(null)}>やめる</button>
                </>
              ) : (
                <button onClick={() => setPendingListDelete(currentListId)}>保存から削除</button>
              )}
            </div>
          ) : (
            <p className="hint">まだ保存したメンバーはありません。名簿を作ったあと、下で名前を付けて保存すると、次回からワンタッチで読み込めます。</p>
          )}
          <div className="row">
            <input value={listName} onChange={(e) => setListName(e.target.value)} placeholder="例：いつもの会" style={{ minWidth: 140 }} aria-label="保存する名前" />
            <button
              disabled={!listName.trim() || r.members.length === 0}
              onClick={() => {
                const name = listName.trim()
                const overwrite = r.savedLists.some((l) => l.name === name)
                r.saveList(name)
                setListId(useRosterStore.getState().savedLists.find((l) => l.name === name)?.id ?? '')
                setListMessage(`今の名簿（${r.members.length}人）を「${name}」として${overwrite ? '上書き' : ''}保存しました。`)
                setListName('')
              }}
            >
              今の名簿を保存
            </button>
          </div>
          <div className="row">
            <label className="file-button">
              ファイルから読み込む
              <input
                type="file"
                accept=".txt,.csv,text/plain,text/csv"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  const names = parseNames(await file.text())
                  const { added, existing } = r.addMemberNames(names)
                  setListMessage(`「${file.name}」から${names.length}人を読み込みました（追加${added}人${existing > 0 ? `・名簿にいた${existing}人は出席に` : ''}）。`)
                }}
              />
            </label>
            <button disabled={r.members.length === 0} onClick={() => downloadTextFile('参加者名簿.txt', r.members.map((m) => m.name).join('\n') + '\n')}>
              名簿をファイルに書き出す
            </button>
          </div>
          <p className="hint">ファイルは1行に1人の名前を書いたテキスト（.txt）です。ブラウザの保存データが消えたときや、別の端末へ移すときに使えます。</p>
          {listMessage && <p>{listMessage}</p>}
        </div>

        <div className="row">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} style={{ flex: 1, minWidth: 200 }} placeholder={'山田\n佐藤\n鈴木'} />
          <button
            onClick={() => {
              r.addMembers(text)
              setText('')
            }}
            disabled={!text.trim()}
          >
            追加
          </button>
          <button onClick={() => r.addAi()} title="AIプレイヤーを名簿に1人追加します">
            AIを追加
          </button>
        </div>
        {r.members.length > 0 && (
          <div className="row" style={{ marginTop: 8 }}>
            {pendingBulk ? (
              <>
                <span>選択した{selectedIds.length}人を名簿から削除しますか？</span>
                <button
                  onClick={() => {
                    r.removeMembers(selectedIds)
                    setSelected(new Set())
                    setPendingBulk(false)
                  }}
                >
                  削除する
                </button>
                <button onClick={() => setPendingBulk(false)}>やめる</button>
              </>
            ) : (
              <button disabled={selectedIds.length === 0} onClick={() => setPendingBulk(true)}>
                選択した{selectedIds.length}人を一括削除
              </button>
            )}
          </div>
        )}
        {r.members.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="すべて選択"
                    title="すべて選択／解除"
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(r.members.map((m) => m.id)))}
                  />
                </th>
                <th>出席</th>
                <th>名前</th>
                <th title="AIプレイヤーにするか（準備中の試合の席にいれば、その席も切り替わります）">AI</th>
                <th>参加済み</th>
                <th>予定含む合計</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {r.members.map((m) => (
                <tr key={m.id} style={{ opacity: m.present ? 1 : 0.5 }}>
                  <td>
                    <input type="checkbox" aria-label={`${m.name}を選択`} checked={selected.has(m.id)} onChange={() => toggleSelect(m.id)} />
                  </td>
                  <td>
                    <input type="checkbox" checked={m.present} onChange={() => r.togglePresent(m.id)} />
                  </td>
                  <td>
                    <input value={m.name} onChange={(e) => r.renameMember(m.id, e.target.value)} />
                  </td>
                  <td>
                    <label className="toggle-switch" title={`${m.name}をAIにする`}>
                      <input type="checkbox" aria-label={`${m.name}をAIにする`} checked={!!m.isAi} onChange={(e) => setMemberAi(m.id, e.target.checked)} />
                      <span className="toggle-slider" />
                    </label>
                  </td>
                  <td>{countFor(m.id, 'played')}</td>
                  <td>{countFor(m.id)}</td>
                  <td>
                    {pendingDelete === m.id ? (
                      <div className="row">
                        <button
                          onClick={() => {
                            r.removeMember(m.id)
                            setPendingDelete(null)
                          }}
                        >
                          本当に削除
                        </button>
                        <button onClick={() => setPendingDelete(null)}>やめる</button>
                      </div>
                    ) : (
                      <button onClick={() => setPendingDelete(m.id)}>削除</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>組み合わせの作成</h2>
        <div className="row">
          <label>
            試合数
            <WheelField
              value={r.plannedGames}
              options={GAME_COUNT_OPTIONS}
              unit="戦"
              title="試合数"
              onCommit={(v) => v != null && r.setPlannedGames(v)}
              fallback={<input type="number" min={1} max={20} value={r.plannedGames} onChange={(e) => r.setPlannedGames(Number(e.target.value))} style={{ width: 70 }} />}
            />
          </label>
          <label>
            ルール（既定）
            <select
              value={r.defaultRule.playerCount}
              onChange={(e) => r.setDefaultRule({ playerCount: Number(e.target.value) as SupportedPlayerCount })}
              aria-label="既定の村の人数"
              style={{ width: 150 }}
            >
              {SUPPORTED_PLAYER_COUNTS.map((c) => (
                <option key={c} value={c}>
                  {villageLabel(c)}
                </option>
              ))}
            </select>
          </label>
          {hasFox(r.defaultRule.playerCount) && (
            <label className="toggle-with-labels" style={{ flexDirection: 'row', whiteSpace: 'nowrap' }} title="妖狐を人間の人数に数えるか（人狼陣営の勝利条件）">
              妖狐を人間に
              数えない
              <span className="toggle-switch">
                <input
                  type="checkbox"
                  aria-label="既定：妖狐を人間に数える"
                  checked={r.defaultRule.foxCountsAsHuman}
                  onChange={(e) => r.setDefaultRule({ foxCountsAsHuman: e.target.checked })}
                />
                <span className="toggle-slider" />
              </span>
              数える
            </label>
          )}
          <span className="hint">
            {rosterHasAi ? `名簿のAI（出席）: ${aiCount}人。毎試合参加します` : `現在のAI席: ${aiCount}人`}
            （人間の参加人数は、村の人数 {r.defaultRule.playerCount}人 − AI{aiCount}人 ＝ {Math.max(1, r.defaultRule.playerCount - aiCount)}人）
          </span>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <button disabled={presentCount === 0} onClick={() => r.generateSchedule()}>
            残りの試合の組み合わせを作成
          </button>
          <span className="hint">終了済みの試合はそのまま残し、未実施の試合だけを出席者から作り直します（参加回数の少ない人・直前に休んだ人を優先）。</span>
        </div>
        {message && <p>{message}</p>}
      </section>

      {games.length > 0 && (
        <section className="card roster-schedule">
          <h2>試合ごとの参加者</h2>
          <p className="hint">未実施の試合は、升目を押して参加／不参加を切り替えられます。押したままドラッグすると、なぞった升目をまとめて同じ状態に切り替えます（縦・横どちらにも動かせます）。</p>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>名前</th>
                  {games.map((g) => (
                    <th key={g.id}>
                      {g.index}戦目
                      <div className="hint">
                        {g.participantIds.length}人{g.status === 'played' ? '・終了' : ''}
                      </div>
                      {renderRule(g)}
                    </th>
                  ))}
                  <th>回数</th>
                </tr>
              </thead>
              <tbody>
                {r.members.map((m) => (
                  <tr key={m.id}>
                    <td>
                      {m.name}
                      {m.isAi && <span className="chip-ai">AI</span>}
                    </td>
                    {games.map((g) => {
                      const on = g.participantIds.includes(m.id)
                      const planned = g.status === 'planned'
                      return (
                        <td
                          key={g.id}
                          className={`roster-cell${on ? ' on' : ''}${planned ? ' paintable' : ' played'}`}
                          data-rostercell={planned ? `${g.id}/${m.id}` : undefined}
                          onPointerDown={planned ? (e) => startPaint(e, g.id, m.id, on) : undefined}
                        >
                          {on ? '●' : ''}
                        </td>
                      )
                    })}
                    <td>{countFor(m.id)}</td>
                  </tr>
                ))}
                <tr>
                  <td></td>
                  {games.map((g) => (
                    <td key={g.id}>
                      {g.status === 'planned' ? (
                        <div className="roster-actions">
                          <button onClick={() => apply(g.id)}>登録へ反映</button>
                          <button onClick={() => r.setGameStatus(g.id, 'played')}>終了済みにする</button>
                        </div>
                      ) : (
                        <button onClick={() => r.setGameStatus(g.id, 'planned')}>未実施に戻す</button>
                      )}
                    </td>
                  ))}
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {r.members.length > 0 && (
        <section className="card">
          {pendingClear ? (
            <div className="row">
              <span>名簿と組み合わせをすべて削除しますか？</span>
              <button
                onClick={() => {
                  r.clearAll()
                  setPendingClear(false)
                }}
              >
                すべて削除する
              </button>
              <button onClick={() => setPendingClear(false)}>やめる</button>
            </div>
          ) : (
            <button onClick={() => setPendingClear(true)}>名簿と組み合わせをすべて削除</button>
          )}
        </section>
      )}
    </div>
  )
}
