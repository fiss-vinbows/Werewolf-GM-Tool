// 対局記録（終了時点のGameState）を、ある投票の直前の状態へ巻き戻す（リプレイ評価用）。
// 「その人が投票した瞬間に見えていた情報」をAIに渡し、人間の実際の投票と同じ条件でAIの判断を比べるために使う。
import type { CoRecord, GameState, ResultClaim, Vote, VoteRound } from '../domain/types'

// round の中の vote を投じる直前の状態を作る。
export function gameBeforeVote(game: GameState, round: VoteRound, vote: Vote): GameState {
  const roundIndex = game.voteRounds.findIndex((r) => r.id === round.id)
  // その時点までに記録されていたCO・公表結果の通し番号。旧データで記録がない場合は日付で区切る。
  const cutoff = vote.afterEventOrder ?? lastEventOrderBeforeDay(game, round.day + 1)

  const coRecords: CoRecord[] = game.coRecords
    .filter((c) => c.eventOrder <= cutoff && c.day <= round.day)
    .map((c) => {
      // 後で撤回・スライドしたCOは、この時点ではまだ有効だった。
      const endedLater = c.status !== 'active' && (c.ended ? c.ended.order > cutoff : false)
      return endedLater ? { ...c, status: 'active', ended: null } : { ...c }
    })

  const resultClaims: ResultClaim[] = game.resultClaims
    .filter((c) => c.eventOrder <= cutoff && c.announcedDay <= round.day)
    .map((c) => {
      // 後で訂正した公表は、この時点ではまだ有効だった。
      const retractedLater = c.retracted && (c.retractedAt ? c.retractedAt.order > cutoff : false)
      return retractedLater ? { ...c, retracted: false, retractedAt: null } : { ...c }
    })

  const voteRounds: VoteRound[] = game.voteRounds.slice(0, roundIndex + 1).map((r) => {
    if (r.id !== round.id) return { ...r, votes: [...r.votes], aiDecisions: [] }
    return {
      ...r,
      votes: r.votes.filter((v) => v.order < vote.order),
      executedId: null,
      resolved: false,
      aiDecisions: [],
    }
  })

  // その日より前に死亡した人だけを死亡扱いにする（処刑は1日1回、襲撃はその日の夜）。
  const players = game.players.map((p) => (p.death && p.death.day < round.day ? { ...p } : { ...p, alive: true, death: null }))

  return {
    ...game,
    day: round.day,
    phase: 'vote',
    players,
    coRecords,
    resultClaims,
    voteRounds,
    nightRecords: game.nightRecords.filter((n) => n.day < round.day),
    aiNightDecisions: [],
    finished: false,
    winner: null,
    history: [],
  }
}

// 指定した日より前に記録されたCO・公表結果の通し番号の最大値（旧データ向けの区切り）。
function lastEventOrderBeforeDay(game: GameState, day: number): number {
  const orders = [
    ...game.coRecords.filter((c) => c.day < day).map((c) => c.eventOrder),
    ...game.resultClaims.filter((c) => c.announcedDay < day).map((c) => c.eventOrder),
  ]
  return orders.length > 0 ? Math.max(...orders) : 0
}
