import { describe, expect, it } from 'vitest'
import { createInitialGameState } from '../factory'
import type { CoRecord, GameState, PlayerId, ResultClaim, RoleKey, Vote, VoteRound } from '../types'
import { buildAiView } from './view'
import { centralVoteOrder, decideVote } from './vote'
import { adoptedMediumResults, villageScores } from './analysis'
import { LEGACY_AI_PARAMS, type AiParams } from './params'
import { inferRoles } from './inference'
import { publicEvidence } from './speechEvidence'

// 13人：p1〜p3 人狼、p4 狂人、p5 予言者、p6 霊媒師、p7 狩人、p8〜p13 村人
const ROLES: RoleKey[] = ['wolf', 'wolf', 'wolf', 'madman', 'seer', 'medium', 'bodyguard', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager']

function setup(aiId: PlayerId, day = 1): GameState {
  const g = createInitialGameState()
  g.players = g.players.map((p, i) => ({ ...p, actualRole: ROLES[i], isAi: p.id === aiId }))
  g.day = day
  g.phase = 'vote'
  return g
}

let order = 0
function co(g: GameState, playerId: PlayerId, role: RoleKey, day = 1) {
  const rec: CoRecord = { id: `co${++order}`, eventOrder: order, day, claimedRole: role, playerId, recordedAt: '', status: 'active', supersedes: null, note: '', afterVoteCount: null }
  g.coRecords.push(rec)
}
function claim(g: GameState, kind: 'seer' | 'medium', speakerId: PlayerId, targetId: PlayerId, result: 'wolf' | 'not-wolf', targetDay = 2) {
  const c: ResultClaim = { id: `c${++order}`, eventOrder: order, coId: '', kind, speakerId, targetId, targetDay, announcedDay: g.day, result, recordedAt: '', retracted: false }
  g.resultClaims.push(c)
}
function round(g: GameState, kind: VoteRound['kind'] = 'normal', votes: [PlayerId, PlayerId][] = [], candidateIds?: PlayerId[]): VoteRound {
  const r: VoteRound = {
    id: `r${++order}`,
    day: g.day,
    kind,
    aiOrder: 7,
    votes: votes.map(([voterId, targetId], i): Vote => ({ voterId, targetId, recordedAt: '', order: i + 1, globalOrder: i + 1 })),
    candidateIds: candidateIds ?? g.players.filter((p) => p.alive).map((p) => p.id),
    executedId: null,
    resolved: false,
    nextVoteOrder: votes.length + 1,
  }
  g.voteRounds.push(r)
  return r
}
function kill(g: GameState, id: PlayerId, cause: 'execution' | 'wolf-attack', day: number) {
  g.players = g.players.map((p) => (p.id === id ? { ...p, alive: false, death: { day, phase: cause === 'execution' ? 'execution' : 'night', trueCause: cause, publicCause: cause === 'execution' ? '処刑' : '襲撃' } } : p))
}
const seq = (...xs: number[]) => {
  let i = 0
  return () => xs[i++ % xs.length]
}
function decide(g: GameState, aiId: PlayerId, r: VoteRound, rng = seq(0), params?: AiParams) {
  return decideVote(buildAiView(g, aiId, { currentRoundId: r.id }), r, rng, params)
}
// 従来の判断（推理を使わない、評価点・霊媒結果の割れのルール）を確かめるテスト用。
const legacy = (g: GameState, aiId: PlayerId, r: VoteRound, rng = seq(0)) => decide(g, aiId, r, rng, LEGACY_AI_PARAMS)

describe('情報フィルタ', () => {
  it('村人AIには真の配役・夜の行動・決選の当該票を渡さない', () => {
    const g = setup('p8', 2)
    g.nightRecords.push({ day: 1, seer: { day: 1, targetId: 'p1', result: 'wolf' }, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null })
    const r = round(g, 'runoff1', [['p9', 'p1']], ['p1', 'p2'])
    const view = buildAiView(g, 'p8', { currentRoundId: r.id })
    expect(JSON.stringify(view)).not.toContain('actualRole')
    expect(view.ownSeerResults).toEqual([])
    expect(view.wolfMateIds).toEqual([])
    expect(view.voteRounds.find((x) => x.id === r.id)!.votes).toEqual([])
  })
  it('予言者AIは初日白と前夜までの自分の結果だけを知る', () => {
    const g = setup('p5', 2)
    g.day1WhiteNotice = 'p9'
    g.nightRecords.push({ day: 1, seer: { day: 1, targetId: 'p1', result: 'wolf' }, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null })
    g.nightRecords.push({ day: 2, seer: { day: 2, targetId: 'p2', result: 'wolf' }, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null })
    const view = buildAiView(g, 'p5')
    expect(view.ownSeerResults.map((r) => r.targetId)).toEqual(['p9', 'p1'])
  })
  it('狂人AIは人狼の正体を知らない', () => {
    expect(buildAiView(setup('p4'), 'p4').wolfMateIds).toEqual([])
    expect(buildAiView(setup('p1'), 'p1').wolfMateIds).toEqual(['p2', 'p3'])
  })
})

describe('投票方針', () => {
  it('方針A: 初日単独CO者には投票しない', () => {
    const g = setup('p8')
    co(g, 'p9', 'seer')
    const r = round(g)
    for (let i = 0; i < 12; i++) {
      const res = decide(g, 'p8', r, seq(i / 12))
      expect(res.targetId).not.toBe('p9')
      expect(res.targetId).not.toBe('p8')
    }
  })
  it('方針C: 予言者AIは自分の黒へ0票でも継続投票し、白には投票しない', () => {
    const g = setup('p5', 2)
    g.nightRecords.push({ day: 1, seer: { day: 1, targetId: 'p2', result: 'wolf' }, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null })
    co(g, 'p2', 'seer', 2) // 黒を出した相手が後から予言者CO
    const r = round(g, 'normal', [['p8', 'p9'], ['p10', 'p9']])
    expect(decide(g, 'p5', r).targetId).toBe('p2')
  })
  it('方針B: 真予言者AIは騙り予言者に投票しない', () => {
    const g = setup('p5', 2)
    co(g, 'p4', 'seer')
    const r = round(g, 'normal', [['p8', 'p4'], ['p9', 'p4']])
    for (let i = 0; i < 12; i++) expect(decide(g, 'p5', r, seq(i / 12)).targetId).not.toBe('p4')
  })
  it('予言者2COの両黒は確定人狼として投票する', () => {
    const g = setup('p8', 2)
    co(g, 'p5', 'seer'); co(g, 'p4', 'seer')
    claim(g, 'seer', 'p5', 'p1', 'wolf'); claim(g, 'seer', 'p4', 'p1', 'wolf')
    expect(decide(g, 'p8', round(g)).targetId).toBe('p1')
  })
  it('破綻者（初日の黒）に既得票があれば重ねる', () => {
    const g = setup('p8', 2)
    co(g, 'p5', 'seer'); co(g, 'p4', 'seer')
    claim(g, 'seer', 'p4', 'p10', 'wolf', 1)
    const r = round(g, 'normal', [['p9', 'p4']])
    expect(decide(g, 'p8', r).targetId).toBe('p4')
  })
  it('方針C-2c: 初日に霊媒CO者へ先行票の過半数が集中したらローラーに参加', () => {
    const g = setup('p8')
    co(g, 'p6', 'medium'); co(g, 'p3', 'medium')
    const r = round(g, 'normal', [['p9', 'p6'], ['p10', 'p6'], ['p11', 'p3'], ['p12', 'p1']])
    expect(decide(g, 'p8', r).targetId).toBe('p6')
  })
  it('ちょうど半数ではローラーを認識しない', () => {
    const g = setup('p8')
    co(g, 'p6', 'medium'); co(g, 'p3', 'medium')
    const r = round(g, 'normal', [['p9', 'p6'], ['p10', 'p1']])
    const res = decide(g, 'p8', r)
    expect(res.reasons.join()).not.toContain('ローラー')
  })
  it('人狼AIは仲間に投票しないが、決選で候補が全員仲間なら投票する', () => {
    const g = setup('p1')
    const r = round(g)
    for (let i = 0; i < 12; i++) expect(['p2', 'p3', 'p1']).not.toContain(decide(g, 'p1', r, seq(i / 12)).targetId)
    const run = round(g, 'runoff1', [], ['p2', 'p3'])
    expect(['p2', 'p3']).toContain(decide(g, 'p1', run).targetId)
  })
  it('狂人AIは自分に黒を出した予言者CO者を人狼扱いして投票しない', () => {
    const g = setup('p4', 2)
    co(g, 'p1', 'seer')
    claim(g, 'seer', 'p1', 'p4', 'wolf')
    const r = round(g)
    for (let i = 0; i < 12; i++) expect(decide(g, 'p4', r, seq(i / 12)).targetId).not.toBe('p1')
  })
  it('村人AIは決選で確定白しかいなければ役職者でない方を選ぶ', () => {
    const g = setup('p8', 2)
    co(g, 'p5', 'seer')
    claim(g, 'seer', 'p5', 'p9', 'not-wolf')
    co(g, 'p4', 'seer', 2) // 2人目の予言者
    claim(g, 'seer', 'p4', 'p9', 'not-wolf')
    claim(g, 'seer', 'p4', 'p5', 'not-wolf')
    claim(g, 'seer', 'p5', 'p4', 'not-wolf')
    const run = round(g, 'runoff1', [], ['p9', 'p5'])
    // 両者とも全予言者から白。単独CO扱いでないため役職者保護の対象外 → ランダム
    expect(['p9', 'p5']).toContain(decide(g, 'p8', run).targetId)
  })
  it('霊媒結果で人狼と判定された処刑者に投票した人は選ばれにくい', () => {
    const g = setup('p6', 2)
    const r1 = round(g, 'normal', [['p8', 'p1'], ['p9', 'p1'], ['p10', 'p11']])
    r1.resolved = true; r1.executedId = 'p1'
    kill(g, 'p1', 'execution', 1)
    g.nightRecords.push({ day: 1, seer: null, seerSkipped: false, medium: { day: 1, targetId: 'p1', result: 'wolf' }, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null })
    const r2 = round(g)
    const res = legacy(g, 'p6', r2, seq(0.5))
    expect(res.reasons.some((x) => x.includes('評価点'))).toBe(true)
    expect(res.reasons.join()).toContain('プレイヤー8 40')
  })
})

describe('方針D: 中央順', () => {
  it('13人なら7番目、8人なら4か5番目', () => {
    expect(centralVoteOrder(13)).toBe(7)
    expect(centralVoteOrder(7)).toBe(4)
    expect(centralVoteOrder(8, () => 0.1)).toBe(4)
    expect(centralVoteOrder(8, () => 0.9)).toBe(5)
  })
})

describe('11章: パワープレイ', () => {
  it('11-2: 狂人AIは最初の人狼CO者の公開済みの票に追従する（後からのCO者には切り替えない）', () => {
    const g = setup('p4', 3)
    co(g, 'p2', 'wolf', 3)
    co(g, 'p1', 'wolf', 3)
    const r = round(g, 'normal', [['p1', 'p9'], ['p2', 'p8']])
    expect(decide(g, 'p4', r).targetId).toBe('p8')
  })
  it('11-2: 追従先が人狼CO者でも追従する', () => {
    const g = setup('p4', 3)
    co(g, 'p2', 'wolf', 3)
    co(g, 'p1', 'wolf', 3)
    const r = round(g, 'normal', [['p2', 'p1']])
    expect(decide(g, 'p4', r).targetId).toBe('p1')
  })
  it('11-2: 最初のCO者が死亡したら次のCO者に切り替える', () => {
    const g = setup('p4', 3)
    co(g, 'p2', 'wolf', 2)
    co(g, 'p1', 'wolf', 2)
    kill(g, 'p2', 'execution', 2)
    const r = round(g, 'normal', [['p1', 'p10']])
    expect(decide(g, 'p4', r).targetId).toBe('p10')
  })
  it('11-2: 追従対象の票が見えなければ、人狼CO者を除いてランダム', () => {
    const g = setup('p4', 3)
    co(g, 'p1', 'wolf', 3)
    const r = round(g, 'normal', [])
    for (const x of [0, 0.3, 0.6, 0.99]) expect(decide(g, 'p4', r, seq(x)).targetId).not.toBe('p1')
  })
  it('11-2: 追従先が自分なら自分と人狼CO者を除いてランダム', () => {
    const g = setup('p4', 3)
    co(g, 'p1', 'wolf', 3)
    const r = round(g, 'normal', [['p1', 'p4']])
    const t = decide(g, 'p4', r).targetId
    expect(['p1', 'p4']).not.toContain(t)
  })
  it('11-5: 決選では直前ラウンドの公開済み票が候補に残っていれば追従', () => {
    const g = setup('p4', 3)
    co(g, 'p1', 'wolf', 3)
    const r1 = round(g, 'normal', [['p1', 'p9'], ['p2', 'p8']])
    r1.resolved = true
    const r2 = round(g, 'runoff1', [], ['p8', 'p9'])
    expect(decide(g, 'p4', r2).targetId).toBe('p9')
  })
  it('11-4: 人狼AIは人狼COした仲間の票に追従する（仲間への票でも）', () => {
    const g = setup('p1', 3)
    co(g, 'p2', 'wolf', 3)
    const r = round(g, 'normal', [['p2', 'p3']])
    expect(decide(g, 'p1', r).targetId).toBe('p3')
  })
  it('11-4: 仲間でない人の人狼COには追従しない', () => {
    const g = setup('p1', 3)
    co(g, 'p9', 'wolf', 3)
    const r = round(g, 'normal', [['p9', 'p2']])
    for (const x of [0, 0.5, 0.99]) expect(['p2', 'p3']).not.toContain(decide(g, 'p1', r, seq(x)).targetId)
  })
  it('11-6: 村人AIは最初の人狼CO者に投票する', () => {
    const g = setup('p8', 3)
    co(g, 'p3', 'wolf', 3)
    co(g, 'p1', 'wolf', 3)
    const r = round(g, 'normal', [])
    expect(decide(g, 'p8', r).targetId).toBe('p3')
  })
  it('11-6: 予言者・霊媒師・狩人AIも人狼CO者に投票する', () => {
    for (const ai of ['p5', 'p6', 'p7']) {
      const g = setup(ai, 3)
      co(g, 'p2', 'wolf', 3)
      const r = round(g, 'normal', [])
      expect(decide(g, ai, r).targetId).toBe('p2')
    }
  })
  it('11-6: 予言者AIは人狼CO者に先行票があれば自分の黒判定より合わせ、なければ黒判定へ', () => {
    const g = setup('p5', 3)
    g.nightRecords.push({ day: 1, seer: { day: 1, targetId: 'p1', result: 'wolf' }, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null })
    co(g, 'p2', 'wolf', 3)
    expect(decide(g, 'p5', round(g, 'normal', [['p9', 'p2']])).targetId).toBe('p2')
    expect(decide(g, 'p5', round(g, 'normal', [['p9', 'p10']])).targetId).toBe('p1')
  })
  it('11-6: 人狼CO者が複数なら票の多い人に合わせる', () => {
    const g = setup('p8', 3)
    co(g, 'p3', 'wolf', 3)
    co(g, 'p1', 'wolf', 3)
    const r = round(g, 'normal', [['p9', 'p1'], ['p10', 'p1'], ['p11', 'p3']])
    expect(decide(g, 'p8', r).targetId).toBe('p1')
  })
  it('11-6: 狂人CO者に先行票があれば重ね、なければランダム', () => {
    const g = setup('p8', 3)
    co(g, 'p4', 'madman', 3)
    const r = round(g, 'normal', [['p9', 'p4']])
    expect(decide(g, 'p8', r).targetId).toBe('p4')
    const g2 = setup('p8', 3)
    co(g2, 'p4', 'madman', 3)
    const r2 = round(g2, 'normal', [['p9', 'p10']])
    expect(decide(g2, 'p8', r2).reasons.join()).toContain('先行票がない')
  })
})

describe('7-4: 破綻の解除', () => {
  // p9が予言者COし、初日の結果として黒（破綻条件E）→ 撤回して解除。
  function released(g: GameState) {
    co(g, 'p5', 'seer', 1)
    co(g, 'p9', 'seer', 1)
    claim(g, 'seer', 'p9', 'p10', 'wolf', 1)
    g.resultClaims[g.resultClaims.length - 1].retracted = true
  }
  it('撤回で矛盾が解消したら、現在の破綻者からは外れ、解除済みとして扱う', () => {
    const g = setup('p8', 2)
    released(g)
    const r = round(g, 'normal', [['p11', 'p9']])
    const res = decide(g, 'p8', r, seq(0.5))
    expect(res.reasons.join()).toContain('解除済みの破綻者')
    expect(res.reasons.join()).not.toContain('破綻者へ投票')
    // ローラーがなければ先行票に重ねず、重み付きランダム（選ばれやすさ2倍）で選ぶ。
    expect(res.reasons.join()).not.toContain('重ねる')
  })
  it('撤回されていなければ現在の破綻者のまま', () => {
    const g = setup('p8', 2)
    co(g, 'p5', 'seer', 1)
    co(g, 'p9', 'seer', 1)
    claim(g, 'seer', 'p9', 'p10', 'wolf', 1)
    const r = round(g, 'normal', [['p11', 'p9']])
    expect(decide(g, 'p8', r).reasons.join()).toContain('破綻者へ投票')
  })
  it('解除済みの破綻者が0票でローラーもなければ、通常の判断へ進む', () => {
    const g = setup('p8', 2)
    released(g)
    const r = round(g, 'normal', [['p11', 'p12']])
    expect(decide(g, 'p8', r, seq(0.5)).reasons.join()).toContain('解除済みの破綻者:')
  })
  it('撤回時点の記録あり：撤回の後に起きた出来事とは組み合わせない', () => {
    // p9が2日目に p10 へ黒 → 2日目のうちに撤回 → 2日目の夜に p10 が襲撃死（3日目に公開）。
    // 黒と襲撃死は同時に存在していないので、破綻（条件A）の履歴にはならない。
    const g = setup('p8', 3)
    co(g, 'p5', 'seer', 1)
    co(g, 'p9', 'seer', 1)
    claim(g, 'seer', 'p9', 'p10', 'wolf', 2)
    const c = g.resultClaims[g.resultClaims.length - 1]
    c.announcedDay = 2
    c.retracted = true
    c.retractedAt = { order: ++order, day: 2 }
    kill(g, 'p10', 'wolf-attack', 2)
    co(g, 'p11', 'bodyguard', 3)
    const r = round(g, 'normal', [['p12', 'p9']])
    expect(decide(g, 'p8', r).reasons.join()).not.toContain('解除済み')
  })
  it('撤回時点の記録あり：襲撃死の公開後に撤回したら解除済みとして扱う', () => {
    const g = setup('p8', 4)
    co(g, 'p5', 'seer', 1)
    co(g, 'p9', 'seer', 1)
    claim(g, 'seer', 'p9', 'p10', 'wolf', 2)
    const c = g.resultClaims[g.resultClaims.length - 1]
    c.announcedDay = 2
    kill(g, 'p10', 'wolf-attack', 2)
    co(g, 'p11', 'bodyguard', 3) // 3日目の時点：黒と襲撃死が同時に存在（破綻）
    c.retracted = true
    c.retractedAt = { order: ++order, day: 3 }
    const r = round(g, 'normal', [['p12', 'p9']])
    expect(decide(g, 'p8', r).reasons.join()).toContain('解除済み（A:')
  })
  it('他人の撤回で条件から外れた場合は解除済みにしない', () => {
    // 確定霊媒師p6がp10に白、予言者CO者p9がp10に黒（条件C）→ 霊媒師が白を撤回。
    const g = setup('p8', 3)
    co(g, 'p5', 'seer', 1)
    co(g, 'p9', 'seer', 1)
    co(g, 'p6', 'medium', 1)
    claim(g, 'seer', 'p9', 'p10', 'wolf', 1)
    g.resultClaims[g.resultClaims.length - 1].targetDay = 2
    kill(g, 'p10', 'execution', 2)
    claim(g, 'medium', 'p6', 'p10', 'not-wolf', 2)
    co(g, 'p11', 'bodyguard', 3)
    const m = g.resultClaims[g.resultClaims.length - 1]
    m.retracted = true
    m.retractedAt = { order: ++order, day: 3 }
    const r = round(g, 'normal', [['p12', 'p9']])
    expect(decide(g, 'p8', r).reasons.join()).not.toContain('解除済み')
  })
  it('狂人AIは解除済みの人を人狼扱いしない', () => {
    const g = setup('p4', 2)
    released(g)
    const r = round(g, 'normal', [])
    expect(decide(g, 'p4', r).reasons.join()).not.toContain('人狼扱いで投票対象外')
  })
})

describe('C項目: 投票・ローラー', () => {
  it('C-2: 霊媒結果の割れが複数あれば平等に扱い、先行票のある黒側の霊媒師に重ねる', () => {
    const g = setup('p8', 3)
    co(g, 'p6', 'medium', 1)
    co(g, 'p9', 'medium', 1)
    kill(g, 'p10', 'execution', 1)
    kill(g, 'p11', 'execution', 2)
    claim(g, 'medium', 'p6', 'p10', 'wolf', 1)
    claim(g, 'medium', 'p9', 'p10', 'not-wolf', 1)
    claim(g, 'medium', 'p9', 'p11', 'wolf', 2)
    claim(g, 'medium', 'p6', 'p11', 'not-wolf', 2)
    // 2つ目の割れで黒を出したp9に先行票がある → 最初の割れだけを見ていた旧実装ではp9に重ねない。
    const r = round(g, 'normal', [['p12', 'p9']])
    expect(legacy(g, 'p8', r).targetId).toBe('p9')
  })
  function rollerGame(aiId: PlayerId) {
    const g = setup(aiId, 2)
    co(g, 'p6', 'medium', 1)
    co(g, 'p2', 'medium', 1)
    const d1 = round(g, 'normal', [['p8', 'p6'], ['p9', 'p6'], ['p10', 'p2']])
    d1.day = 1
    d1.resolved = true
    return g
  }
  it('C-4: 人狼AIは仲間を除いてローラーに参加する', () => {
    const g = rollerGame('p1')
    const r = round(g, 'normal', [['p9', 'p2']])
    // 仲間のp2は除き、残るローラー対象p6へ。
    expect(decide(g, 'p1', r).targetId).toBe('p6')
  })
  it('C-4: 狂人AIもローラー対象のうち票の多い人へ重ねる', () => {
    const g = rollerGame('p4')
    const r = round(g, 'normal', [['p9', 'p2'], ['p10', 'p2']])
    expect(decide(g, 'p4', r).targetId).toBe('p2')
  })
  it('C-5: 初日の決選の公開済み票からもローラーを認識する', () => {
    const g = setup('p8', 2)
    co(g, 'p6', 'medium', 1)
    co(g, 'p9', 'medium', 1)
    const n1 = round(g, 'normal', [['p10', 'p11'], ['p11', 'p6'], ['p12', 'p13']])
    n1.day = 1; n1.resolved = true
    const r1 = round(g, 'runoff1', [['p10', 'p6'], ['p12', 'p6'], ['p13', 'p11']], ['p6', 'p11'])
    r1.day = 1; r1.resolved = true
    const r = round(g, 'normal', [])
    expect(decide(g, 'p8', r).reasons.join()).toContain('初日の決選投票')
  })
  it('C-6: ローラー開始後に同じ役職をCOした人も対象に加える', () => {
    const g = setup('p8', 2)
    co(g, 'p6', 'medium', 1)
    co(g, 'p9', 'medium', 1)
    const d1 = round(g, 'normal', [['p10', 'p6'], ['p11', 'p9']])
    d1.day = 1; d1.resolved = true
    kill(g, 'p6', 'execution', 1)
    kill(g, 'p9', 'wolf-attack', 1)
    co(g, 'p12', 'medium', 2)
    const r = round(g, 'normal', [])
    expect(decide(g, 'p8', r).targetId).toBe('p12')
  })
  it('C-7: 決選では直前ラウンドの得票を先行票の代わりに使う', () => {
    const g = setup('p8', 3)
    co(g, 'p3', 'wolf', 3)
    co(g, 'p1', 'wolf', 3)
    const n = round(g, 'normal', [['p9', 'p1'], ['p10', 'p1'], ['p11', 'p3'], ['p12', 'p3']])
    n.resolved = true
    // 直前ラウンドで p1 と p3 が同数 → 同数なら最初にCOした p3。p1 に多ければ p1。
    n.votes.push({ voterId: 'p13', targetId: 'p1', recordedAt: '', order: 5, globalOrder: 5 })
    const r = round(g, 'runoff1', [], ['p1', 'p3'])
    expect(decide(g, 'p8', r).targetId).toBe('p1')
  })
  it('C-8: 人狼AIは仲間以外の破綻者に先行票があれば重ねる', () => {
    const g = setup('p1', 2)
    co(g, 'p5', 'seer', 1)
    co(g, 'p9', 'seer', 1)
    claim(g, 'seer', 'p9', 'p10', 'wolf', 1) // 初日の黒（破綻条件E）
    const r = round(g, 'normal', [['p11', 'p9']])
    expect(decide(g, 'p1', r).targetId).toBe('p9')
  })
  it('C-10: 霊媒CO者全員が黒なら人狼の処刑を確認済みとして余裕数を計算する', () => {
    const g = setup('p8', 2)
    co(g, 'p6', 'medium', 1)
    co(g, 'p9', 'medium', 1)
    kill(g, 'p1', 'execution', 1)
    claim(g, 'medium', 'p6', 'p1', 'wolf', 1)
    claim(g, 'medium', 'p9', 'p1', 'wolf', 1)
    const r = round(g, 'normal', [])
    expect(decide(g, 'p8', r, seq(0.5)).reasons.join()).toContain('残存人外最大3人')
  })
  it('C-13: 狂人COした人（霊媒結果は人間）への投票は0点', () => {
    const g = setup('p8', 2)
    co(g, 'p6', 'medium', 1)
    co(g, 'p4', 'madman', 1)
    const d1 = round(g, 'normal', [['p9', 'p4'], ['p10', 'p11']])
    d1.day = 1; d1.resolved = true; d1.executedId = 'p4'
    kill(g, 'p4', 'execution', 1)
    claim(g, 'medium', 'p6', 'p4', 'not-wolf', 1)
    const r = round(g, 'normal', [])
    const reasons = legacy(g, 'p8', r, seq(0.5)).reasons.join()
    expect(reasons).not.toContain('プレイヤー9 -10')
    // 対照：狂人COを撤回させると通常どおり－10になる。
    g.coRecords.find((c) => c.playerId === 'p4')!.status = 'retracted'
    expect(legacy(g, 'p8', round(g, 'normal', []), seq(0.5)).reasons.join()).toContain('プレイヤー9 -10')
  })
  it('C-12: 投票時点で破綻していた人への票は、後で人狼と分かっても0点（破綻前の票は通常どおり）', () => {
    const g = setup('p8', 3)
    co(g, 'p5', 'seer', 1)
    co(g, 'p9', 'seer', 1)
    co(g, 'p6', 'medium', 1)
    const before = order
    claim(g, 'seer', 'p9', 'p10', 'wolf', 1) // 初日の黒（破綻条件E）
    const after = order
    const d2 = round(g, 'normal', [['p11', 'p9'], ['p12', 'p9']])
    d2.day = 2; d2.resolved = true; d2.executedId = 'p9'
    d2.votes[0].afterEventOrder = after // 破綻の公開後の票
    d2.votes[1].afterEventOrder = before // 破綻の公開前の票（比較用）
    kill(g, 'p9', 'execution', 2)
    claim(g, 'medium', 'p6', 'p9', 'wolf', 2)
    const view = buildAiView(g, 'p8')
    const scores = villageScores(view, adoptedMediumResults(view))
    expect(scores.get('p11') ?? 0).toBe(0)
    expect(scores.get('p12')).toBe(40)
  })
})

describe('AI視点の真偽（2026-10-05、実ゲームの再現）', () => {
  // 予言者CO：p11（真）・p12（偽）、霊媒師CO：p4、3日目に狩人CO：p8。AIはp13（村人）。
  function base(day: number) {
    const g = setup('p13', day)
    co(g, 'p11', 'seer', 1)
    claim(g, 'seer', 'p11', 'p2', 'not-wolf', 1)
    co(g, 'p12', 'seer', 1)
    claim(g, 'seer', 'p12', 'p4', 'not-wolf', 1)
    co(g, 'p4', 'medium', 1)
    kill(g, 'p10', 'execution', 1)
    claim(g, 'seer', 'p11', 'p5', 'wolf', 2)
    claim(g, 'seer', 'p12', 'p5', 'not-wolf', 2)
    claim(g, 'medium', 'p4', 'p10', 'not-wolf', 1)
    kill(g, 'p5', 'execution', 2)
    kill(g, 'p4', 'wolf-attack', 2)
    co(g, 'p8', 'bodyguard', 3)
    claim(g, 'seer', 'p11', 'p8', 'not-wolf', 3)
    claim(g, 'seer', 'p12', 'p13', 'wolf', 3) // 偽の予言者がAIに黒
    return g
  }
  it('3日目：偽の予言者に投票し、真予言者とその白を候補から外し、余裕数に処刑済みの黒を数える', () => {
    const g = base(3)
    const r = round(g, 'normal', [['p12', 'p13'], ['p11', 'p12'], ['p8', 'p12'], ['p3', 'p13'], ['p1', 'p13']])
    for (const x of [0, 0.3, 0.6, 0.99]) {
      const res = decide(g, 'p13', r, seq(x))
      expect(res.targetId).toBe('p12')
      const reasons = res.reasons.join()
      expect(reasons).toContain('余裕1')
      expect(reasons).toContain('プレイヤー11（AI視点の真予言者')
      expect(reasons).toContain('プレイヤー2（AI視点の真予言者プレイヤー11の白）')
      // p8は単独狩人COとして投票対象外（真予言者の白でもある）。
      expect(reasons).toContain('プレイヤー8（単独狩人CO')
    }
  })
  it('4日目：真予言者の黒を確定人狼として投票する（余裕1）', () => {
    const g = base(4)
    kill(g, 'p12', 'execution', 3)
    kill(g, 'p8', 'wolf-attack', 3)
    claim(g, 'seer', 'p11', 'p3', 'wolf', 4)
    const r = round(g, 'normal', [['p11', 'p3'], ['p3', 'p11'], ['p7', 'p3'], ['p1', 'p3']])
    for (const x of [0, 0.5, 0.99]) {
      const res = decide(g, 'p13', r, seq(x))
      expect(res.targetId).toBe('p3')
      expect(res.reasons.join()).toContain('余裕1')
    }
  })
  it('狩人CO者がGで発表した護衛成功先は、GMの護衛成功通知があれば投票対象外', () => {
    const g = setup('p13', 3)
    co(g, 'p8', 'bodyguard', 2)
    g.nightRecords.push({ day: 1, seer: null, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: { day: 1, targetId: 'p9', success: true }, guardSkipped: false, wolf: null })
    g.resultClaims.push({ id: 'cg', eventOrder: ++order, coId: '', kind: 'guard', speakerId: 'p8', targetId: 'p9', targetDay: 1, announcedDay: 3, result: 'guard-success', recordedAt: '', retracted: false })
    const r = round(g, 'normal', [['p10', 'p9']])
    expect(decide(g, 'p13', r).reasons.join()).toContain('プレイヤー9（狩人COの護衛成功先（G））')
  })
  it('2日目以降に単独で狩人COした人も、対抗がなければ投票対象外', () => {
    const g = setup('p13', 3)
    co(g, 'p8', 'bodyguard', 3)
    const r = round(g, 'normal', [['p10', 'p8']])
    const reasons = decide(g, 'p13', r).reasons.join()
    expect(reasons).toContain('プレイヤー8（単独狩人CO（3日目から対抗なし））')
    // 対抗が出たら守らない。
    co(g, 'p9', 'bodyguard', 3)
    expect(decide(g, 'p13', round(g, 'normal', [['p10', 'p8']])).reasons.join()).not.toContain('単独狩人CO')
  })
  it('単独で予言者COした人の白は投票対象外（2026-10-09修正）', () => {
    const g = setup('p13', 2)
    co(g, 'p5', 'seer', 1)
    claim(g, 'seer', 'p5', 'p3', 'not-wolf', 2)
    const r = round(g, 'normal', [['p10', 'p3']])
    for (const x of [0, 0.3, 0.6, 0.99]) {
      const res = decide(g, 'p13', r, seq(x))
      expect(res.targetId).not.toBe('p3')
      expect(res.reasons.join()).toContain('プレイヤー3（単独の予言者CO者から白）')
    }
  })
})

describe('推理（vote-rule-16）', () => {
  // ユーザーの例：自分が霊媒師で、人狼だと分かった処刑者に投票したAさんに、予言者CO者から黒が出た。
  function exampleGame() {
    const g = setup('p6', 2)
    co(g, 'p5', 'seer', 1) // 本物の予言者
    co(g, 'p4', 'seer', 1) // 狂人の騙り
    co(g, 'p6', 'medium', 1)
    const d1 = round(g, 'normal', [['p8', 'p1'], ['p9', 'p1'], ['p2', 'p10'], ['p3', 'p10']])
    d1.day = 1; d1.resolved = true; d1.executedId = 'p1'
    kill(g, 'p1', 'execution', 1)
    g.nightRecords.push({ day: 1, seer: null, seerSkipped: false, medium: { day: 1, targetId: 'p1', result: 'wolf' }, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null })
    claim(g, 'seer', 'p5', 'p11', 'not-wolf', 2)
    claim(g, 'seer', 'p4', 'p8', 'wolf', 2) // 人狼に投票したp8（Aさん）へ黒
    return g
  }

  it('人狼に投票した実績のある人へ黒を出した予言者CO者は、偽物の可能性が高いと推理する', () => {
    const g = exampleGame()
    const inf = inferRoles(buildAiView(g, 'p6'))
    expect(inf.pWolf.get('p8')!).toBeLessThan(0.2)
    expect(inf.pTrueClaim.get('p4')!).toBeLessThan(inf.pTrueClaim.get('p5')!)
    // 人狼の処刑者に投票しなかったp2・p3のほうが、p8より人狼の可能性が高い。
    expect(inf.pWolf.get('p2')!).toBeGreaterThan(inf.pWolf.get('p8')!)
  })

  it('黒を出された人（p8）より、黒を出した予言者CO者（p4）へ多く投票する', () => {
    const g = exampleGame()
    const r = round(g, 'normal', [])
    const count = (id: PlayerId) => Array.from({ length: 200 }, (_, i) => decide(g, 'p6', r, seq((i + 0.5) / 200)).targetId).filter((t) => t === id).length
    expect(count('p4')).toBeGreaterThan(count('p8'))
  })

  it('襲撃で死亡した人は人狼ではなく、本物の霊媒結果と矛盾する組み合わせは除かれる', () => {
    const g = exampleGame()
    kill(g, 'p12', 'wolf-attack', 1)
    claim(g, 'medium', 'p6', 'p1', 'wolf', 1)
    const inf = inferRoles(buildAiView(g, 'p8'))
    expect(inf.pWolf.get('p12')!).toBeLessThan(0.001)
    // p6は単独の霊媒CO者で、p1に黒 → p1は人狼の可能性が高い
    // （p6が偽物で本物の霊媒師が潜んでいる可能性も少し残るため、確実ではない）。
    expect(inf.pWolf.get('p1')!).toBeGreaterThan(0.7)
  })
})

describe('投票時の発言', () => {
  it('発言には投票先の名前が入る', () => {
    const g = setup('p8', 2)
    const r = round(g)
    const d = decide(g, 'p8', r)
    const name = g.players.find((p) => p.id === d.targetId)!.displayName
    expect(d.speech).toContain(`${name}さん`)
    expect(d.speech).toMatch(/投票します。|です。/)
  })

  it('人狼AIが仲間の人狼COに追従しても、発言で仲間関係を明かさない', () => {
    const g = setup('p2', 2)
    co(g, 'p1', 'wolf', 2)
    const r = round(g, 'normal', [['p1', 'p9']])
    const d = decide(g, 'p2', r)
    expect(d.targetId).toBe('p9')
    expect(d.speech).not.toMatch(/仲間|人狼CO|追従/)
  })

  it('自分の予言で人狼と判定した相手への投票では、役職を明かさない言い方にする', () => {
    const g = setup('p5', 2)
    g.nightRecords.push({ day: 1, seer: { day: 1, targetId: 'p1', result: 'wolf' }, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null })
    const r = round(g)
    const d = decide(g, 'p5', r)
    expect(d.targetId).toBe('p1')
    expect(d.speech).not.toMatch(/予言/)
  })
})

describe('発言の根拠（公開情報のみ）', () => {
  // 1日目：p4（狂人）が予言者CO、p6が霊媒師CO。p4はp11とp9に人狼判定。
  // 1日目にp9を処刑（霊媒で人間）、2日目にp1を処刑（霊媒で人狼）。p10は2日目にp1ではなくp11へ投票。
  function scene() {
    const g = setup('p13', 1)
    co(g, 'p4', 'seer', 1)
    co(g, 'p6', 'medium', 1)
    claim(g, 'seer', 'p4', 'p11', 'wolf', 1)
    claim(g, 'seer', 'p4', 'p9', 'wolf', 1)
    const r1 = round(g, 'normal', [['p10', 'p9'], ['p8', 'p9'], ['p12', 'p9'], ['p11', 'p8']])
    r1.resolved = true
    r1.executedId = 'p9'
    kill(g, 'p9', 'execution', 1)
    g.day = 2
    claim(g, 'medium', 'p6', 'p9', 'not-wolf', 1)
    const r2 = round(g, 'normal', [['p10', 'p11'], ['p8', 'p1'], ['p12', 'p1']])
    r2.resolved = true
    r2.executedId = 'p1'
    kill(g, 'p1', 'execution', 2)
    g.day = 3
    claim(g, 'medium', 'p6', 'p1', 'wolf', 2)
    const r3 = round(g)
    return { g, view: buildAiView(g, 'p13', { currentRoundId: r3.id }), r3 }
  }

  it('霊媒で人狼と出た人に投票していない・霊媒で人間と出た人に投票した', () => {
    const { view } = scene()
    const ev = publicEvidence(view, 'p10')
    expect(ev.map((e) => e.kind)).toEqual(['missedWolf', 'votedHuman'])
    expect(ev[0].text).toBe('プレイヤー10さんは2日目、霊媒で人狼と出たプレイヤー1さんではなく、プレイヤー11さんに投票していました。')
    expect(ev[1].text).toBe('プレイヤー10さんは1日目、霊媒で人間と出たプレイヤー9さんに投票していました。')
  })

  it('予言者CO者からの人狼判定と、霊媒と食い違う予言結果', () => {
    const { view } = scene()
    expect(publicEvidence(view, 'p11').map((e) => e.kind)).toContain('seerBlack')
    const p4 = publicEvidence(view, 'p4')
    expect(p4.map((e) => e.kind)).toEqual(['blackOnHuman'])
    expect(p4[0].text).toBe('プレイヤー4さんが人狼判定を出したプレイヤー9さんは、霊媒で人間でした。')
  })

  it('霊媒師AIでも、公表されていない自分の霊媒結果は根拠に使わない', () => {
    const { g } = scene()
    // p6の公表を消し、AIをp6（霊媒師）にする。p6の実結果（夜の記録）は残る。
    g.resultClaims = g.resultClaims.filter((c) => c.kind !== 'medium')
    g.players = g.players.map((p) => ({ ...p, isAi: p.id === 'p6' }))
    g.nightRecords.push({ day: 2, seer: null, seerSkipped: false, medium: { day: 2, targetId: 'p1', result: 'wolf' }, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null } as never)
    const view = buildAiView(g, 'p6', { currentRoundId: g.voteRounds[g.voteRounds.length - 1].id })
    expect(publicEvidence(view, 'p10')).toEqual([])
  })

  it('投票の発言に根拠が付く', () => {
    const { g, r3 } = scene()
    const d = decide(g, 'p13', r3, seq(0.01))
    const evidence = publicEvidence(buildAiView(g, 'p13', { currentRoundId: r3.id }), d.targetId)
    for (const e of evidence.slice(0, 2)) expect(d.speech).toContain(e.text)
    expect(d.speech).not.toContain('決め手はありませんが')
  })
})

describe('人狼陣営AIは初日の単独CO者に投票しない', () => {
  // rngを0〜0.99まで振って、投票先の候補を集める。
  function targets(g: GameState, aiId: PlayerId): Set<PlayerId> {
    const out = new Set<PlayerId>()
    for (let i = 0; i < 100; i++) {
      const r = round(g)
      out.add(decide(g, aiId, r, seq(i / 100)).targetId)
      g.voteRounds.pop()
    }
    return out
  }
  it('人狼AI：初日に単独COした予言者（p5）へは投票しない', () => {
    const g = setup('p1', 2)
    co(g, 'p5', 'seer', 1)
    const t = targets(g, 'p1')
    expect(t.has('p5')).toBe(false)
    expect(t.size).toBeGreaterThan(1)
  })
  it('狂人AI：初日に単独COした霊媒師（p6）へは投票しない', () => {
    const g = setup('p4', 2)
    co(g, 'p6', 'medium', 1)
    expect(targets(g, 'p4').has('p6')).toBe(false)
  })
  it('初日に2人COした役職や、2日目以降の単独COは投票対象になりうる', () => {
    const g = setup('p1', 2)
    co(g, 'p5', 'seer', 1)
    co(g, 'p8', 'seer', 1)
    co(g, 'p6', 'medium', 2)
    const t = targets(g, 'p1')
    expect(t.has('p5') || t.has('p8')).toBe(true)
    expect(t.has('p6')).toBe(true)
  })
  it('候補が単独CO者だけなら例外として除外を解除する', () => {
    const g = setup('p1', 2)
    co(g, 'p5', 'seer', 1)
    const r = round(g, 'runoff1', [], ['p2', 'p5'])
    expect(decide(g, 'p1', r).targetId).toBe('p5')
  })
})
