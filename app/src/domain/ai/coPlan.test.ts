import { describe, expect, it } from 'vitest'
import { createInitialGameState } from '../factory'
import type { CoRecord, GameState, RoleKey, VoteRound } from '../types'
import { pendingAiCoProposals } from './coPlan'

// p1をAIにして、指定の実役職・日・ゲームIDを割り当てた状態を作る。
function withAi(role: RoleKey, seed = 'g0', day = 1): GameState {
  const g = createInitialGameState()
  g.meta.gameId = seed
  g.day = day
  g.players = g.players.map((p) => (p.id === 'p1' ? { ...p, isAi: true, actualRole: role } : p))
  return g
}

function co(playerId: string, claimedRole: RoleKey, status: CoRecord['status'] = 'active', day = 1): CoRecord {
  return { id: `co-${playerId}-${claimedRole}`, eventOrder: 1, day, claimedRole, playerId, recordedAt: '', status, supersedes: null, note: '', afterVoteCount: null }
}

// p1へ指定票数が入った通常投票（未確定）を追加する。
function withVotesOnP1(g: GameState, n: number, kind: VoteRound['kind'] = 'normal'): GameState {
  const votes = Array.from({ length: n }, (_, i) => ({ voterId: `p${i + 2}`, targetId: 'p1', recordedAt: '', order: i + 1, globalOrder: i + 1 }))
  g.voteRounds.push({
    id: 'r1', day: g.day, kind, aiOrder: null, votes, candidateIds: ['p1', 'p2'], executedId: null, resolved: false, nextVoteOrder: n + 1,
  })
  return g
}

const SEEDS = Array.from({ length: 200 }, (_, i) => `seed${i}`)
const count = (f: (seed: string) => boolean) => SEEDS.filter(f).length
const kinds = (g: GameState, ctx: 'day' | 'vote', elapsed = 0) => pendingAiCoProposals(g, ctx, elapsed).map((c) => c.kind)

describe('AIの役職CO提案：基本', () => {
  it('村人と人間プレイヤーには提案しない', () => {
    expect(kinds(withAi('villager'), 'vote')).toEqual([])
    const g = withAi('seer')
    g.players = g.players.map((p) => ({ ...p, isAi: false }))
    expect(kinds(g, 'vote')).toEqual([])
  })
  it('すでにCO記録がある（撤回を含む）AIには提案しない', () => {
    const g = withAi('seer', 'g0', 3)
    g.coRecords.push(co('p1', 'seer', 'retracted'))
    expect(kinds(g, 'vote')).toEqual([])
  })
  it('死亡したAIには提案しない', () => {
    const g = withAi('seer', 'g0', 3)
    g.players = g.players.map((p) => (p.id === 'p1' ? { ...p, alive: false, death: { day: 1, phase: 'night', trueCause: 'wolf-attack', publicCause: '襲撃' } } : p))
    expect(kinds(g, 'vote')).toEqual([])
  })
  it('同じゲーム・同じ状態なら何度評価しても結果が変わらない', () => {
    const g = withAi('seer', 'abc')
    expect(kinds(g, 'day', 0.5)).toEqual(kinds(g, 'day', 0.5))
  })
})

describe('予言者・霊媒師のCO時期のランダム性', () => {
  it('初日にCOするゲームも、2日目以降まで潜伏するゲームもある', () => {
    const day1 = count((s) => kinds(withAi('seer', s, 1), 'vote').length === 1)
    expect(day1).toBeGreaterThan(60)
    expect(day1).toBeLessThan(180)
  })
  it('初日でも、昼画面の開口一番に出るとは限らない（議論の途中・投票中のCOがある）', () => {
    const opening = count((s) => kinds(withAi('medium', s, 1), 'day', 0).length === 1)
    const late = count((s) => kinds(withAi('medium', s, 1), 'day', 1).length === 1)
    const voteOnly = count((s) => kinds(withAi('medium', s, 1), 'vote').length === 1 && kinds(withAi('medium', s, 1), 'day', 1).length === 0)
    expect(opening).toBeGreaterThan(0)
    expect(late).toBeGreaterThan(opening)
    expect(voteOnly).toBeGreaterThan(0)
  })
  it('議論の途中のCOは、タイマーが進むにつれて通知される', () => {
    const early = count((s) => kinds(withAi('seer', s, 1), 'day', 0.1).length === 1)
    const mid = count((s) => kinds(withAi('seer', s, 1), 'day', 0.8).length === 1)
    expect(mid).toBeGreaterThan(early)
  })
  it('3日目までには必ずCOの通知が出る（投票画面）', () => {
    expect(count((s) => kinds(withAi('seer', s, 3), 'vote').length === 1)).toBe(SEEDS.length)
  })
})

describe('狩人', () => {
  it('通常は潜伏する', () => {
    expect(kinds(withAi('bodyguard'), 'vote')).toEqual([])
  })
  it('他者が狩人COしたら対抗COする。即時のことも、1日様子見のこともある', () => {
    const make = (s: string, day: number) => {
      const g = withAi('bodyguard', s, day)
      g.coRecords.push(co('p2', 'bodyguard'))
      return g
    }
    const sameDay = count((s) => kinds(make(s, 1), 'vote').includes('counter'))
    expect(sameDay).toBeGreaterThan(0)
    expect(sameDay).toBeLessThan(SEEDS.length)
    expect(count((s) => kinds(make(s, 2), 'vote').includes('counter'))).toBe(SEEDS.length)
  })
  it('投票が2票集まったら回避COする（投票画面のみ・即時）', () => {
    const g = withVotesOnP1(withAi('bodyguard'), 2)
    expect(pendingAiCoProposals(g, 'vote').map((c) => [c.role, c.kind])).toEqual([['bodyguard', 'avoid']])
    expect(pendingAiCoProposals(g, 'day')).toEqual([])
  })
  it('票が1票だけ、または他の人の方が多いときは回避COしない', () => {
    expect(kinds(withVotesOnP1(withAi('bodyguard'), 1), 'vote')).toEqual([])
    const g = withVotesOnP1(withAi('bodyguard'), 2)
    for (let i = 0; i < 3; i++) g.voteRounds[0].votes.push({ voterId: `p${i + 6}`, targetId: 'p9', recordedAt: '', order: 10 + i, globalOrder: 10 + i })
    expect(kinds(g, 'vote')).toEqual([])
  })
})

describe('人狼・狂人', () => {
  it('狂人は予言者COが2人未満なら騙ることがある（騙らないゲームもある）', () => {
    const fakes = count((s) => kinds(withAi('madman', s, 3), 'vote').includes('fake'))
    expect(fakes).toBeGreaterThan(80)
    expect(fakes).toBeLessThan(SEEDS.length)
  })
  it('予言者が2人COしていても、狂人は3人目として騙ることがある。4人目は騙らない', () => {
    const make = (s: string, n: number) => {
      const g = withAi('madman', s, 3)
      for (let i = 0; i < n; i++) g.coRecords.push(co(`p${i + 2}`, 'seer'))
      // 霊媒師は騙れない状態（2人CO済み）にして、予言者だけを対象にする。
      g.coRecords.push(co('p9', 'medium'), co('p10', 'medium'))
      return g
    }
    expect(count((s) => kinds(make(s, 2), 'vote').includes('fake'))).toBeGreaterThan(0)
    expect(count((s) => kinds(make(s, 3), 'vote').includes('fake'))).toBe(0)
  })
  it('霊媒師を騙るのは2人目まで（3人目の霊媒師COは本物だけ）', () => {
    const make = (s: string, n: number, role: RoleKey) => {
      const g = withAi(role, s, 3)
      for (let i = 0; i < n; i++) g.coRecords.push(co(`p${i + 2}`, 'medium'))
      // 予言者は騙れない状態（3人CO済み）にして、霊媒師だけを対象にする。
      g.coRecords.push(co('p9', 'seer'), co('p10', 'seer'), co('p11', 'seer'))
      return g
    }
    for (const role of ['madman', 'wolf'] as RoleKey[]) {
      expect(count((s) => kinds(make(s, 1, role), 'vote').includes('fake'))).toBeGreaterThan(0)
      expect(count((s) => kinds(make(s, 2, role), 'vote').includes('fake'))).toBe(0)
    }
    // 本物の霊媒師AIは、すでに2人COしていても3人目としてCOできる。
    const real = withAi('medium', 'g0', 3)
    real.coRecords.push(co('p2', 'medium'), co('p3', 'medium'))
    expect(kinds(real, 'vote')).toEqual(['counter'])
  })
  it('予言者・霊媒師・狩人のすべてが上限なら、回避COは狩人にフォールバックする', () => {
    const g = withVotesOnP1(withAi('wolf', 'g0', 2), 2)
    g.coRecords.push(co('p2', 'seer'), co('p3', 'seer'), co('p4', 'seer'), co('p5', 'medium'), co('p6', 'medium'))
    expect(pendingAiCoProposals(g, 'vote').map((c) => [c.role, c.kind])).toEqual([['bodyguard', 'avoid']])
  })
  it('人狼は、CO者のいる予言者・霊媒師に対抗して騙る。いなければ潜伏する', () => {
    expect(count((s) => kinds(withAi('wolf', s, 3), 'vote').length > 0)).toBe(0)
    const make = (s: string) => {
      const g = withAi('wolf', s, 2)
      g.coRecords.push(co('p2', 'seer'))
      return g
    }
    const fakes = count((s) => kinds(make(s), 'vote').includes('fake'))
    expect(fakes).toBeGreaterThan(0)
    expect(fakes).toBeLessThan(SEEDS.length)
  })
  it('騙りCOを新たに始めるのは3日目まで', () => {
    expect(count((s) => kinds(withAi('madman', s, 4), 'vote').length > 0)).toBe(0)
  })
  it('騙る役職は予言者に限らず、霊媒師を騙るゲームもある', () => {
    const roles = new Set(SEEDS.flatMap((s) => pendingAiCoProposals(withAi('madman', s, 3), 'vote').map((c) => c.role)))
    expect(roles).toEqual(new Set(['seer', 'medium']))
  })
  it('投票が集まったら、CO者の少ない役職（狩人）を騙って回避COする', () => {
    const g = withVotesOnP1(withAi('wolf', 'g0', 2), 2)
    expect(pendingAiCoProposals(g, 'vote').map((c) => [c.role, c.kind])).toEqual([['bodyguard', 'avoid']])
  })
  it('決選投票の候補になったら回避COする', () => {
    const g = withVotesOnP1(withAi('madman', 'g0', 2), 0, 'runoff1')
    expect(kinds(g, 'vote')).toEqual(['avoid'])
  })
})

describe('予言者・霊媒師の対抗CO', () => {
  it('本物の予言者・霊媒師は、他者が同じ役職をCOしたら予定日を待たず対抗COする（即時または1日後）', () => {
    for (const role of ['seer', 'medium'] as RoleKey[]) {
      const make = (s: string, day: number) => {
        const g = withAi(role, s, day)
        g.coRecords.push(co('p2', role))
        return g
      }
      const same = count((s) => kinds(make(s, 1), 'vote').includes('counter'))
      expect(same).toBeGreaterThan(0)
      expect(same).toBeLessThan(SEEDS.length)
      expect(count((s) => kinds(make(s, 2), 'vote').includes('counter'))).toBe(SEEDS.length)
    }
  })

  it('人狼・狂人も、予言者COが出たら対抗して騙ることがある（騙らないゲームもある）', () => {
    for (const role of ['wolf', 'madman'] as RoleKey[]) {
      const n = count((s) => {
        const g = withAi(role, s, 2)
        g.coRecords.push(co('p2', 'seer'))
        return kinds(g, 'vote').includes('counter')
      })
      expect(n).toBeGreaterThan(0)
      expect(n).toBeLessThan(SEEDS.length)
    }
  })

  it('騙りの対抗は上限を超えない（予言者3人CO済みなら予言者は騙らない）', () => {
    const g = withAi('madman', 'g0', 2)
    g.coRecords.push(co('p2', 'seer'), co('p3', 'seer'), co('p4', 'seer'))
    expect(pendingAiCoProposals(g, 'vote').filter((c) => c.role === 'seer')).toEqual([])
  })
})
