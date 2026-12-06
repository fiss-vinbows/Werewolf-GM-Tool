import { describe, expect, it } from 'vitest'
import { useGameStore } from './gameStore'
import { createInitialGameState } from '../domain/factory'
import type { GameState, RoleKey } from '../domain/types'
import { buildAiView } from '../domain/ai/view'
import { autonomousVoteSlots, decideVoteTiming } from '../domain/ai/vote'

// 13人：p1〜p3 人狼、p4 狂人、p5 予言者、p6 霊媒師、p7 狩人、p8〜p13 村人
const ROLES: RoleKey[] = ['wolf', 'wolf', 'wolf', 'madman', 'seer', 'medium', 'bodyguard', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager']

function setup(aiIds: string[], day = 2): GameState {
  const g = createInitialGameState()
  g.players = g.players.map((p, i) => ({ ...p, actualRole: ROLES[i], isAi: aiIds.includes(p.id) }))
  g.day = day
  g.phase = 'vote'
  return g
}

describe('AIの投票の順番（自律、2026-12-06）', () => {
  it('人狼・狂人は遅め、決め手のない村人はランダム', () => {
    const g = setup(['p1', 'p4', 'p8'])
    expect(decideVoteTiming(buildAiView(g, 'p1')).tendency).toBe('late')
    expect(decideVoteTiming(buildAiView(g, 'p4')).tendency).toBe('late')
    expect(decideVoteTiming(buildAiView(g, 'p8')).tendency).toBe('free')
  })

  it('黒を出した予言者AIは早めに投票する', () => {
    const g = setup(['p5'])
    g.nightRecords.push({ day: 1, seer: { day: 1, targetId: 'p2', result: 'wolf' }, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null })
    const plan = decideVoteTiming(buildAiView(g, 'p5'))
    expect(plan.tendency).toBe('early')
    expect(plan.reason).toContain('投票先が決まっている')
  })

  it('早めは前の3分の1、遅めは後ろの3分の1。同じ番にはならない', () => {
    const slots = autonomousVoteSlots(
      [
        { aiId: 'a', tendency: 'early' },
        { aiId: 'b', tendency: 'early' },
        { aiId: 'c', tendency: 'late' },
        { aiId: 'd', tendency: 'late' },
      ],
      12,
      () => 0,
    )
    expect(slots.get('a')).toBe(1)
    expect(slots.get('b')).toBe(2)
    expect(slots.get('c')).toBe(9)
    expect(slots.get('d')).toBe(10)
  })

  it('設定が自律（未設定も含む）なら順番を記録し、中央順は使わない', () => {
    useGameStore.setState({ game: setup(['p1', 'p8']) })
    const id = useGameStore.getState().startVoteRound({ day: 2, kind: 'normal', aiOrder: 7, candidateIds: [] })
    const r = useGameStore.getState().game.voteRounds.find((x) => x.id === id)!
    expect(r.aiOrder).toBeNull()
    expect(r.aiTiming?.map((t) => t.aiId)).toEqual(['p1', 'p8'])
    expect(r.aiTiming!.find((t) => t.aiId === 'p1')!.slot).toBeGreaterThanOrEqual(13 - 5 + 1)
  })

  it('中央固定なら従来どおり中央順を使う', () => {
    const g = setup(['p1', 'p8'])
    g.meta.aiVoteTiming = 'central'
    useGameStore.setState({ game: g })
    const id = useGameStore.getState().startVoteRound({ day: 2, kind: 'normal', aiOrder: null, candidateIds: [] })
    const r = useGameStore.getState().game.voteRounds.find((x) => x.id === id)!
    expect(r.aiOrder).toBe(7)
    expect(r.aiTiming).toBeUndefined()
  })
})
