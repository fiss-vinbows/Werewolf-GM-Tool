import { describe, expect, it } from 'vitest'
import { createInitialGameState } from '../domain/factory'
import type { CoRecord, GameState, ResultClaim, VoteRound } from '../domain/types'
import { gameBeforeVote } from './snapshot'

const co = (id: string, playerId: string, eventOrder: number, day: number, patch: Partial<CoRecord> = {}): CoRecord => ({
  id, eventOrder, day, claimedRole: 'seer', playerId, recordedAt: '', status: 'active', supersedes: null, note: '', afterVoteCount: null, ...patch,
})
const claim = (id: string, eventOrder: number, day: number, patch: Partial<ResultClaim> = {}): ResultClaim => ({
  id, eventOrder, coId: 'c1', kind: 'seer', speakerId: 'p1', targetId: 'p2', targetDay: day, announcedDay: day, result: 'wolf', recordedAt: '', retracted: false, ...patch,
})

function game(): GameState {
  const g = createInitialGameState()
  g.day = 2
  g.players[4] = { ...g.players[4], alive: false, death: { day: 1, phase: 'execution', trueCause: 'execution', publicCause: '処刑' } }
  g.players[5] = { ...g.players[5], alive: false, death: { day: 2, phase: 'execution', trueCause: 'execution', publicCause: '処刑' } }
  g.coRecords = [co('c1', 'p1', 1, 1), co('c2', 'p3', 5, 2, { status: 'retracted', ended: { order: 9, day: 2 } }), co('c3', 'p4', 10, 2)]
  g.resultClaims = [claim('r1', 4, 2), claim('r2', 8, 2, { retracted: true, retractedAt: { order: 11, day: 2 } })]
  const r1: VoteRound = { id: 'v1', day: 1, kind: 'normal', aiOrder: null, votes: [{ voterId: 'p1', targetId: 'p5', recordedAt: '', order: 1, globalOrder: 1, afterEventOrder: 2 }], candidateIds: [], executedId: 'p5', resolved: true, nextVoteOrder: 2 }
  const r2: VoteRound = {
    id: 'v2', day: 2, kind: 'normal', aiOrder: null, candidateIds: [], executedId: 'p6', resolved: true, nextVoteOrder: 4,
    votes: [
      { voterId: 'p1', targetId: 'p6', recordedAt: '', order: 1, globalOrder: 1, afterEventOrder: 8 },
      { voterId: 'p2', targetId: 'p6', recordedAt: '', order: 2, globalOrder: 2, afterEventOrder: 8 },
      { voterId: 'p3', targetId: 'p6', recordedAt: '', order: 3, globalOrder: 3, afterEventOrder: 12 },
    ],
  }
  g.voteRounds = [r1, r2]
  return g
}

describe('リプレイ評価：投票の直前の状態への巻き戻し', () => {
  it('その時点までの情報だけが見え、後の撤回・訂正はまだ反映されていない', () => {
    const g = game()
    const s = gameBeforeVote(g, g.voteRounds[1], g.voteRounds[1].votes[1])
    expect(s.day).toBe(2)
    // 後で撤回したCOはまだ有効、後で記録されたCOは見えない
    expect(s.coRecords.map((c) => [c.id, c.status])).toEqual([['c1', 'active'], ['c2', 'active']])
    // 後で訂正した公表はまだ有効
    expect(s.resultClaims.map((c) => [c.id, c.retracted])).toEqual([['r1', false], ['r2', false]])
    // 当日のラウンドは自分より前の票だけ、未確定
    expect(s.voteRounds[1].votes.map((v) => v.voterId)).toEqual(['p1'])
    expect(s.voteRounds[1].resolved).toBe(false)
    // 前日の処刑者は死亡、当日の処刑者はまだ生存
    expect(s.players[4].alive).toBe(false)
    expect(s.players[5].alive).toBe(true)
  })
})
