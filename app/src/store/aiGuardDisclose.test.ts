import { describe, expect, it } from 'vitest'
import { useGameStore } from './gameStore'
import { createInitialGameState } from '../domain/factory'
import type { GameState, NightRecord, RoleKey } from '../domain/types'
import { claimResultsFor } from '../domain/ai/coPlan'

// p6がAIの狩人。3日目の昼で、1日目・2日目の夜の護衛が記録済み（2日目の夜は護衛成功）。
const ROLES: RoleKey[] = ['wolf', 'wolf', 'wolf', 'seer', 'medium', 'bodyguard', 'madman', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager']

function night(day: number, patch: Partial<NightRecord>): NightRecord {
  return { day, seer: null, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null, ...patch }
}

function setup(): GameState {
  const g = createInitialGameState()
  g.players = g.players.map((p, i) => ({ ...p, actualRole: ROLES[i], isAi: p.id === 'p6' || p.id === 'p7' }))
  g.day = 3
  g.phase = 'day'
  g.nightRecords = [
    night(1, { bodyguard: { day: 1, targetId: 'p4', success: false } }),
    night(2, { bodyguard: { day: 2, targetId: 'p5', success: true } }),
  ]
  return g
}

describe('AIの狩人COで、初日の夜からの護衛先をすべて公表する（2026-12-06）', () => {
  it('真の狩人は、夜の順に護衛先を出す（成功した夜はG）', () => {
    expect(claimResultsFor(setup(), 'p6', 'bodyguard')).toEqual([
      { targetId: 'p4', result: 'guarded' },
      { targetId: 'p5', result: 'guard-success' },
    ])
  })

  it('騙りの狩人COでは何も公表しない', () => {
    expect(claimResultsFor(setup(), 'p7', 'bodyguard')).toEqual([])
  })

  it('対抗COを記録すると、護衛先が公表結果として残る', () => {
    useGameStore.setState({ game: setup() })
    useGameStore.getState().addCoRecord({ playerId: 'p8', claimedRole: 'bodyguard', day: 3 })
    useGameStore.getState().addCoRecord({ playerId: 'p6', claimedRole: 'bodyguard', day: 3, discloseResults: true })
    const claims = useGameStore.getState().game.resultClaims.filter((c) => c.speakerId === 'p6')
    expect(claims.map((c) => [c.kind, c.targetId, c.result, c.targetDay])).toEqual([
      ['guard', 'p4', 'guarded', 1],
      ['guard', 'p5', 'guard-success', 2],
    ])
  })
})
