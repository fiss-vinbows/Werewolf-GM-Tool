import { describe, expect, it } from 'vitest'
import { createInitialGameState } from './factory'
import { canSpeak, canSpeakDuringVote, isGivingLastWords } from './speech'
import type { GameState, VoteRound } from './types'

function executed(phase: GameState['phase'], deathDay = 2, day = 2): GameState {
  const g = createInitialGameState()
  g.day = day
  g.phase = phase
  g.players = g.players.map((p) =>
    p.id === 'p1' ? { ...p, alive: false, death: { day: deathDay, phase: 'execution', trueCause: 'execution', publicCause: '処刑' } } : p,
  )
  return g
}

describe('遺言での発言', () => {
  it('当日の処刑者は投票フェイズの間だけ発言できる', () => {
    expect(isGivingLastWords(executed('vote'), 'p1')).toBe(true)
    expect(canSpeak(executed('vote'), 'p1')).toBe(true)
    expect(canSpeak(executed('night'), 'p1')).toBe(false)
  })
  it('前日以前の処刑者・襲撃死は発言できない', () => {
    expect(canSpeak(executed('vote', 1, 2), 'p1')).toBe(false)
    const g = executed('vote')
    g.players = g.players.map((p) => (p.id === 'p1' ? { ...p, death: { ...p.death!, trueCause: 'wolf-attack', publicCause: '襲撃' } } : p))
    expect(canSpeak(g, 'p1')).toBe(false)
  })
  it('生存者は発言できる', () => {
    expect(canSpeak(executed('vote'), 'p2')).toBe(true)
  })
})

// 今日の投票ラウンドを足す（voters が投票済み）。
function withRound(g: GameState, voters: string[], kind: VoteRound['kind'] = 'normal'): GameState {
  const round: VoteRound = {
    id: `r${g.voteRounds.length + 1}`,
    day: g.day,
    kind,
    aiOrder: null,
    votes: voters.map((v, i) => ({ voterId: v, targetId: 'p3', recordedAt: '', order: i + 1, globalOrder: i + 1 })),
    candidateIds: [],
    executedId: null,
    resolved: false,
    nextVoteOrder: voters.length + 1,
  }
  return { ...g, voteRounds: [...g.voteRounds, round] }
}

describe('投票中の発言', () => {
  it('投票済みの人は発言できず、まだ投票していない人は発言できる', () => {
    const g = withRound(executed('vote'), ['p2'])
    expect(canSpeakDuringVote(g, 'p2')).toBe(false)
    expect(canSpeakDuringVote(g, 'p4')).toBe(true)
  })
  it('処刑された人は投票済みでも遺言の間は発言できる', () => {
    expect(canSpeakDuringVote(withRound(executed('vote'), ['p1', 'p2']), 'p1')).toBe(true)
  })
  it('決選投票のラウンドに移れば、まだ投票していない扱いに戻る', () => {
    const g = withRound(withRound(executed('vote'), ['p2']), [], 'runoff1')
    expect(canSpeakDuringVote(g, 'p2')).toBe(true)
  })
  it('前日の投票は関係ない', () => {
    const g = withRound(executed('vote'), ['p2'])
    g.day = 3
    expect(canSpeakDuringVote(g, 'p2')).toBe(true)
  })
})
