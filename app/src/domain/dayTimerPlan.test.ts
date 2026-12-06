import { describe, expect, it } from 'vitest'
import { createInitialGameState } from './factory'
import { dayTimerFor, plannedDayTimer, plannedMinutesForDay } from './dayTimerPlan'
import type { GameState, VoteRound } from './types'

const MIN = 60000

function round(day: number, kind: VoteRound['kind']): VoteRound {
  return { id: `r${day}${kind}`, day, kind, aiOrder: null, votes: [], candidateIds: [], executedId: null, resolved: true, nextVoteOrder: 1 }
}

function game(meta: Partial<GameState['meta']> = {}, rounds: VoteRound[] = []): GameState {
  const g = createInitialGameState()
  g.meta = { ...g.meta, ...meta }
  g.voteRounds = rounds
  return g
}

describe('日数ごとの持ち時間', () => {
  it('設定がなければ使わない', () => {
    expect(plannedMinutesForDay({}, 1)).toBeNull()
    expect(plannedMinutesForDay({ dayTimerPlan: [] }, 1)).toBeNull()
  })
  it('最後の日より後は最後の日と同じ', () => {
    const meta = { dayTimerPlan: [6, 5, 4] }
    expect(plannedMinutesForDay(meta, 1)).toBe(6)
    expect(plannedMinutesForDay(meta, 3)).toBe(4)
    expect(plannedMinutesForDay(meta, 7)).toBe(4)
  })
  it('設定がなければ前の日の時間を引き継ぐ', () => {
    expect(dayTimerFor(game(), 2, 5 * MIN).ms).toBe(5 * MIN)
  })
})

describe('決選投票の翌日の短縮', () => {
  const runoff = [round(1, 'normal'), round(1, 'runoff1')]
  it('オンなら、決選投票があった日の翌日だけ1分減らす', () => {
    const g = game({ dayTimerPlan: [6, 5], runoffShortensNextDay: true }, runoff)
    expect(dayTimerFor(g, 2, 0)).toMatchObject({ ms: 4 * MIN, baseMs: 5 * MIN, runoffCut: true })
    expect(dayTimerFor(g, 3, 0)).toMatchObject({ ms: 5 * MIN, runoffCut: false })
  })
  it('オフなら減らさない', () => {
    expect(dayTimerFor(game({ dayTimerPlan: [6, 5] }, runoff), 2, 0).ms).toBe(5 * MIN)
  })
  it('通常投票だけの日の翌日は減らさない', () => {
    expect(dayTimerFor(game({ runoffShortensNextDay: true }, [round(1, 'normal')]), 2, 5 * MIN).ms).toBe(5 * MIN)
  })
  it('日数ごとの設定がないときも、短縮が日ごとに積み重ならない', () => {
    const g = game({ runoffShortensNextDay: true }, [round(1, 'runoff1'), round(2, 'runoff1')])
    g.dayTimer = { running: false, startedAt: null, durationMs: 5 * MIN, remainingMs: 5 * MIN, baseMs: 5 * MIN }
    g.day = 2
    const day2 = plannedDayTimer(g, 2)
    expect(day2).toMatchObject({ durationMs: 4 * MIN, baseMs: 5 * MIN })
    g.dayTimer = day2
    expect(plannedDayTimer(g, 3)).toMatchObject({ durationMs: 4 * MIN, baseMs: 5 * MIN })
  })
  it('0分より短くはしない', () => {
    expect(dayTimerFor(game({ dayTimerPlan: [0], runoffShortensNextDay: true }, runoff), 2, 0).ms).toBe(0)
  })
})
