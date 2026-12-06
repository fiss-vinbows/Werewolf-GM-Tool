import { useEffect, useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { DEFAULT_ROLE_NAMES } from '../domain/types'
import { formatWolfResult } from '../domain/resultLabel'
import { claimResultsFor, pendingAiCoProposals, pendingAiResultNotices, type AiCoContext, type AiCoKind, type DisclosedResult } from '../domain/ai/coPlan'

const KIND_LABELS: Record<AiCoKind, string> = {
  normal: 'CO',
  counter: '対抗CO',
  fake: '騙りCO',
  avoid: '回避CO',
}

// AIからのCO通知。GMが「発言」を押すとCOとして記録され、GMが口頭で他のプレイヤーに伝える。
// 通知が出る時期はAIごとにランダム（開口一番・議論の途中・投票中）。
export function AiCoNotice({ context }: { context: AiCoContext }) {
  const game = useGameStore((s) => s.game)
  const addCoRecord = useGameStore((s) => s.addCoRecord)
  const discloseAiResults = useGameStore((s) => s.discloseAiResults)

  // 議論タイマーの進み具合に応じて「議論の途中」のCOを出すため、昼画面では1秒ごとに再評価する。
  const [, forceTick] = useState(0)
  useEffect(() => {
    if (context !== 'day' || !game.dayTimer.running) return
    const id = setInterval(() => forceTick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [context, game.dayTimer.running])

  const t = game.dayTimer
  const remainingMs = Math.max(0, t.remainingMs - (t.running && t.startedAt ? Date.now() - new Date(t.startedAt).getTime() : 0))
  const elapsedRatio = t.durationMs > 0 ? Math.min(1, Math.max(0, 1 - remainingMs / t.durationMs)) : 0

  const proposals = pendingAiCoProposals(game, context, elapsedRatio)
  const resultNotices = pendingAiResultNotices(game)
  if (proposals.length === 0 && resultNotices.length === 0) return null
  const roleName = (r: keyof typeof DEFAULT_ROLE_NAMES) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const nameOf = (id: string) => game.players.find((p) => p.id === id)?.displayName
  // 結果の書き方：予言・霊媒は白黒（設定の表記）、狩人の護衛先は ○（護衛）／G（護衛成功）。
  const resultLabel = (r: DisclosedResult['result']) =>
    r === 'guarded' ? '○（護衛）' : r === 'guard-success' ? 'G（護衛成功）' : formatWolfResult(r, game.meta.resultLabelStyle)

  return (
    <section className="card">
      <h2>AIからのCO通知（GMが口頭で伝えてください）</h2>
      {resultNotices.map((n) => (
        <div className="row" key={`res-${n.aiId}`}>
          <span>
            <b>AI {nameOf(n.aiId)}</b>（{roleName(n.role)}CO済み）が結果を開示します。
            <div>
              {n.results.map((r, i) => `${n.startIndex + i + 1}. ${nameOf(r.targetId)}＝${resultLabel(r.result)}`).join('　')}
            </div>
          </span>
          <button onClick={() => discloseAiResults(n.aiId)}>発言（結果を記録）</button>
        </div>
      ))}
      {proposals.map((c) => {
        const ai = game.players.find((p) => p.id === c.aiId)
        // 予言者・霊媒師のCOでは、結果をすべて開示する（騙りは適当な結果）。
        // 真の狩人のCOでは、初日の夜からの護衛先をすべて公表する（何日目の夜か付き）。
        const results = claimResultsFor(game, c.aiId, c.role)
        return (
          <div className="row" key={c.aiId}>
            <span>
              <b>AI {ai?.displayName}</b> が <b>{roleName(c.role)}</b> を{KIND_LABELS[c.kind]}します。<span className="hint">{c.reason}</span>
              {results.length > 0 && (
                <div>
                  {c.role === 'bodyguard' ? '公表する護衛先：' : '開示する結果：'}
                  {results
                    .map((r, i) => `${i + 1}. ${game.players.find((p) => p.id === r.targetId)?.displayName}＝${resultLabel(r.result)}${c.role === 'seer' && i === 0 && game.day1WhiteNotice === r.targetId && ai?.actualRole === 'seer' ? '（初日白）' : ''}`)
                    .join('　')}
                </div>
              )}
            </span>
            <button
              onClick={() =>
                addCoRecord({
                  playerId: c.aiId,
                  claimedRole: c.role,
                  day: game.day,
                  // 投票中のCOは「何票目の後か」も記録する。
                  afterVoteCount: context === 'vote' ? game.voteEventCounter : null,
                  discloseResults: true,
                })
              }
            >
              発言（{roleName(c.role)}COを記録）
            </button>
          </div>
        )
      })}
    </section>
  )
}
