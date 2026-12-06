import { describe, expect, it } from 'vitest'
import { createInitialGameState } from '../factory'
import type { GameState, NightRecord, PlayerId, RoleKey } from '../types'
import { buildAiView } from './view'
import { decideGuardTarget, decideSeerTarget, decideWolfAttack } from './night'
import { DEFAULT_AI_PARAMS } from './params'

const ROLES: RoleKey[] = ['wolf', 'wolf', 'wolf', 'madman', 'seer', 'medium', 'bodyguard', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager']

function setup(aiId: PlayerId, day = 1): GameState {
  const g = createInitialGameState()
  g.players = g.players.map((p, i) => ({ ...p, actualRole: ROLES[i], isAi: p.id === aiId }))
  g.day = day
  g.phase = 'night'
  return g
}
let n = 0
function co(g: GameState, playerId: PlayerId, role: RoleKey) {
  g.coRecords.push({ id: `co${++n}`, eventOrder: n, day: 1, claimedRole: role, playerId, recordedAt: '', status: 'active', supersedes: null, note: '', afterVoteCount: null })
}
function night(day: number, patch: Partial<NightRecord>): NightRecord {
  return { day, seer: null, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null, ...patch }
}
function kill(g: GameState, id: PlayerId, day: number) {
  g.players = g.players.map((p) => (p.id === id ? { ...p, alive: false, death: { day, phase: 'night', trueCause: 'wolf-attack', publicCause: '襲撃' } } : p))
}
const rngs = Array.from({ length: 20 }, (_, i) => () => i / 20)

describe('予言対象（方針C-3）', () => {
  it('役職CO者・予言済み・自分を除く', () => {
    const g = setup('p5', 2)
    g.day1WhiteNotice = 'p8'
    co(g, 'p6', 'medium'); co(g, 'p4', 'seer')
    for (const r of rngs) expect(['p5', 'p6', 'p4', 'p8']).not.toContain(decideSeerTarget(buildAiView(g, 'p5'), r).targetId)
  })
  it('B-7: 人狼CO者・狂人CO者も除外し、村人CO者は除外しない', () => {
    const g = setup('p5', 2)
    co(g, 'p1', 'wolf'); co(g, 'p4', 'madman'); co(g, 'p9', 'villager')
    const targets = rngs.map((r) => decideSeerTarget(buildAiView(g, 'p5'), r).targetId)
    for (const t of targets) expect(['p1', 'p4']).not.toContain(t)
    expect(targets).toContain('p9')
  })
  it('通常候補がゼロなら未予言の役職CO者', () => {
    const g = setup('p5', 2)
    co(g, 'p6', 'medium')
    g.players = g.players.map((p) => (['p5', 'p6', 'p8'].includes(p.id) ? p : { ...p, alive: false }))
    g.day1WhiteNotice = 'p8'
    expect(decideSeerTarget(buildAiView(g, 'p5')).targetId).toBe('p6')
  })
})

describe('護衛（5-4-1）', () => {
  it('自分と前夜の護衛先は選ばない', () => {
    const g = setup('p7', 3)
    g.nightRecords.push(night(2, { bodyguard: { day: 2, targetId: 'p9', success: false } }))
    for (const r of rngs) expect(['p7', 'p9']).not.toContain(decideGuardTarget(buildAiView(g, 'p7'), null, r).targetId)
  })
  it('C-15: 護衛成功の翌夜は堅実と捨て護衛を各50％', () => {
    const g = setup('p7', 3)
    co(g, 'p5', 'seer')
    g.nightRecords.push(night(2, { bodyguard: { day: 2, targetId: 'p9', success: true } }))
    expect(decideGuardTarget(buildAiView(g, 'p7'), 'seer', () => 0.1).mode).toBe('solid')
    expect(decideGuardTarget(buildAiView(g, 'p7'), 'seer', () => 0.9).mode).toBe('throwaway')
    // 前夜が捨て護衛なら、成功していても堅実（連続の捨て護衛はしない）。
    expect(decideGuardTarget(buildAiView(g, 'p7'), 'throwaway', () => 0.9).mode).toBe('solid')
  })
  it('前夜が捨て護衛なら確定役職者を守る', () => {
    const g = setup('p7', 3)
    co(g, 'p5', 'seer')
    const res = decideGuardTarget(buildAiView(g, 'p7'), 'throwaway', () => 0.9)
    expect(res.mode).toBe('solid')
    expect(res.targetId).toBe('p5')
  })
  it('今夜の襲撃先は護衛AIには生存として見える', () => {
    const g = setup('p7', 2)
    kill(g, 'p9', 2)
    expect(buildAiView(g, 'p7').players.find((p) => p.id === 'p9')!.alive).toBe(true)
  })
})

describe('襲撃（5-4-2）', () => {
  it('仲間は襲撃せず、偶数なら狩人CO者を最優先', () => {
    const g = setup('p1', 2)
    g.players = g.players.map((p) => (p.id === 'p2' || p.id === 'p3' ? { ...p, alive: false } : p)) // 生存11人
    g.players = g.players.map((p) => (p.id === 'p13' ? { ...p, alive: false } : p)) // 生存10人（偶数）
    co(g, 'p7', 'bodyguard'); co(g, 'p5', 'seer')
    expect(decideWolfAttack(buildAiView(g, 'p1')).targetId).toBe('p7')
  })
  it('確定役職者がいなければ得票の少ない人', () => {
    const g = setup('p1', 1)
    for (const r of rngs) expect(['p1', 'p2', 'p3']).not.toContain(decideWolfAttack(buildAiView(g, 'p1'), r).targetId)
  })
})

describe('夜の行動の推理（night-rule-4）', () => {
  function claimSeer(g: GameState, speakerId: PlayerId, targetId: PlayerId, result: 'wolf' | 'not-wolf') {
    g.resultClaims.push({ id: `c${++n}`, eventOrder: n, coId: '', kind: 'seer', speakerId, targetId, targetDay: 1, announcedDay: g.day, result, recordedAt: '', retracted: false })
  }

  it('人狼AIは（設定で有効なとき）、仲間が騙っている予言者の対抗（本物）を襲撃する', () => {
    const g = setup('p1', 2)
    co(g, 'p5', 'seer') // 本物
    co(g, 'p2', 'seer') // 仲間の人狼の騙り
    const params = { ...DEFAULT_AI_PARAMS, attackLikelyTrue: true }
    const targets = new Set(rngs.map((rng) => decideWolfAttack(buildAiView(g, 'p1'), rng, params).targetId))
    expect([...targets]).toEqual(['p5'])
    // 既定（暫定で無効）では、本物らしさで襲撃先を決めない。
    const defaults = new Set(rngs.map((rng) => decideWolfAttack(buildAiView(g, 'p1'), rng).targetId))
    expect(defaults.size).toBeGreaterThan(1)
  })

  it('狩人AIは、自分に黒を出した予言者CO者ではなく対抗を守る', () => {
    const g = setup('p7', 2)
    co(g, 'p5', 'seer') // 本物
    co(g, 'p4', 'seer') // 狂人の騙り
    claimSeer(g, 'p4', 'p7', 'wolf') // 狩人（自分）に黒 → p4は偽物
    claimSeer(g, 'p5', 'p9', 'not-wolf')
    const seerGuards = rngs.map((rng) => decideGuardTarget(buildAiView(g, 'p7'), null, rng)).filter((d) => d.mode === 'seer')
    expect(seerGuards.length).toBeGreaterThan(0)
    expect(new Set(seerGuards.map((d) => d.targetId))).toEqual(new Set(['p5']))
  })

  it('予言者AIは推理を使っても、死亡者・自分を占わず、候補を1人に偏らせない', () => {
    const g = setup('p5', 2)
    co(g, 'p5', 'seer')
    // 襲撃死したp13は対象外。生存者の人狼確率はほぼ同じなので、どの人も選ばれうる。
    kill(g, 'p13', 1)
    const view = buildAiView(g, 'p5')
    const picks = Array.from({ length: 40 }, (_, i) => decideSeerTarget(view, () => (i + 0.5) / 40).targetId)
    expect(picks).not.toContain('p13')
    expect(picks).not.toContain('p5')
    expect(new Set(picks).size).toBeGreaterThan(3)
  })
})

describe('狩人AI：予言者COが3人以上で2人以上処刑された後の確定霊媒師（2026-12-06）', () => {
  function execute(g: GameState, id: PlayerId, day: number) {
    g.players = g.players.map((p) => (p.id === id ? { ...p, alive: false, death: { day, phase: 'vote', trueCause: 'execution', publicCause: '処刑' } } : p))
  }
  function threeSeers(executed: number): GameState {
    const g = setup('p7', 2)
    co(g, 'p5', 'seer') // 本物
    co(g, 'p4', 'seer') // 狂人の騙り
    co(g, 'p1', 'seer') // 人狼の騙り
    co(g, 'p6', 'medium') // 初日からの単独CO（確定霊媒師）
    if (executed >= 1) execute(g, 'p4', 1)
    if (executed >= 2) execute(g, 'p1', 2)
    return g
  }
  const mediumShare = (g: GameState) =>
    rngs.map((rng) => decideGuardTarget(buildAiView(g, 'p7'), null, rng)).filter((d) => d.mode === 'medium' && d.targetId === 'p6').length

  it('2人処刑された後は、確定霊媒師の区分を重く選ぶ', () => {
    const before = mediumShare(threeSeers(1))
    const after = mediumShare(threeSeers(2))
    // 予言者・霊媒師・その他の3区分：等確率なら約1/3、霊媒師を3倍にすると3/5。
    expect(before).toBe(7)
    expect(after).toBe(12)
    const d = decideGuardTarget(buildAiView(threeSeers(2), 'p7'), null, () => 0.5)
    expect(d.reasons.some((r) => r.includes('確定霊媒師の区分を3倍'))).toBe(true)
  })

  it('霊媒師に対抗がいる（確定していない）ときは重くしない', () => {
    const g = threeSeers(2)
    co(g, 'p9', 'medium')
    const d = decideGuardTarget(buildAiView(g, 'p7'), null, () => 0.5)
    expect(d.reasons.some((r) => r.includes('等確率'))).toBe(true)
  })

  it('倍率1の設定では等確率のまま', () => {
    const g = threeSeers(2)
    const params = { ...DEFAULT_AI_PARAMS, confirmedMediumGuardWeight: 1 }
    const n = rngs.map((rng) => decideGuardTarget(buildAiView(g, 'p7'), null, rng, params)).filter((d) => d.mode === 'medium').length
    expect(n).toBe(7)
  })
})
