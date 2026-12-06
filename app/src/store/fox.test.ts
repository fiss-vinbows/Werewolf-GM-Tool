import { beforeEach, describe, expect, it } from 'vitest'
import { computeWinner, useGameStore } from './gameStore'
import { createInitialGameState } from '../domain/factory'
import { roleCountsFor, roleLayoutRowsFor, type Player, type RoleKey } from '../domain/types'
import { claimResultsFor, pendingAiResultNotices, undisclosedTrueResults } from '../domain/ai/coPlan'
import { isShownAlive } from '../domain/visibility'
import { validateRoleAssignment } from '../domain/roleValidation'

// 15人村（妖狐）：p1〜p3 人狼、p4 予言者、p5 霊媒師、p6 狩人、p7 狂人、p8 妖狐、p9〜p15 村人
const ROLES15: RoleKey[] = ['wolf', 'wolf', 'wolf', 'seer', 'medium', 'bodyguard', 'madman', 'fox', ...Array<RoleKey>(7).fill('villager')]

function player(id: string, role: RoleKey, alive = true): Player {
  return { id, displayName: id, registrationOrder: 1, isAi: false, actualRole: role, alive, death: null }
}

const st = () => useGameStore.getState()
const night = () => st().game.nightRecords.find((n) => n.day === 1)
const byId = (id: string) => st().game.players.find((p) => p.id === id)!

function setupFox15() {
  const g = createInitialGameState()
  g.meta.playerCount = 15
  g.players = ROLES15.map((role, i) => ({ ...player(`p${i + 1}`, role), registrationOrder: i + 1 }))
  g.phase = 'night'
  g.day = 1
  useGameStore.setState({ game: g })
}

describe('人数ごとの役職構成', () => {
  it('11人村：人狼2・村人5（13人から人狼と村人が1人ずつ減る）', () => {
    const c = roleCountsFor(11)
    expect([c.wolf, c.madman, c.seer, c.medium, c.bodyguard, c.fox, c.villager]).toEqual([2, 1, 1, 1, 1, 0, 5])
  })
  it('13人村は基準、14人村は村人+1', () => {
    expect(roleCountsFor(13).villager).toBe(6)
    expect(roleCountsFor(14).villager).toBe(7)
    expect(roleCountsFor(14).fox).toBe(0)
  })
  it('15人村：妖狐1・村人7（13人から村人と妖狐が1人ずつ増える）', () => {
    const c = roleCountsFor(15)
    expect([c.wolf, c.fox, c.villager]).toEqual([3, 1, 7])
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(15)
  })
  it('役職の検証が人数ごとの構成で行われる', () => {
    const g15 = createInitialGameState()
    g15.players = ROLES15.map((role, i) => player(`p${i + 1}`, role))
    expect(validateRoleAssignment(g15.players).valid).toBe(true)
    // 妖狐のいない13人村の構成を15人に当てはめると不正
    expect(validateRoleAssignment(g15.players.map((p) => (p.actualRole === 'fox' ? { ...p, actualRole: 'villager' as RoleKey } : p))).valid).toBe(false)
  })
  it('妖狐の欄は15人村のときだけ表示する', () => {
    expect(roleLayoutRowsFor(13).flat()).not.toContain('fox')
    expect(roleLayoutRowsFor(15).flat()).toContain('fox')
  })
})

describe('勝敗判定（妖狐）', () => {
  const base = (...roles: [RoleKey, boolean][]) => roles.map(([r, alive], i) => player(`q${i}`, r, alive))
  it('妖狐がいなければ従来どおり', () => {
    expect(computeWinner(base(['wolf', false], ['villager', true]))).toBe('village')
    expect(computeWinner(base(['wolf', true], ['villager', true]))).toBe('wolf')
    expect(computeWinner(base(['wolf', true], ['villager', true], ['villager', true]))).toBeNull()
  })
  it('人狼全滅でも妖狐が生き残っていれば妖狐勝利', () => {
    expect(computeWinner(base(['wolf', false], ['villager', true], ['fox', true]))).toBe('fox')
  })
  it('人狼陣営の勝利条件を満たしても妖狐が生き残っていれば妖狐勝利', () => {
    // 人狼1・妖狐1（妖狐を人間に数えて 1 ≧ 1）。
    expect(computeWinner(base(['wolf', true], ['fox', true]))).toBe('fox')
  })
  it('妖狐が死亡していれば村・人狼の勝敗になる', () => {
    expect(computeWinner(base(['wolf', true], ['villager', true], ['fox', false]))).toBe('wolf')
    expect(computeWinner(base(['wolf', false], ['villager', true], ['fox', false]))).toBe('village')
  })
  it('人間に数えるかの設定で、人狼陣営の勝利条件（妖狐生存中は妖狐勝利）の成立が変わる', () => {
    // 人狼1・村人1・妖狐1：妖狐を数える→人間2で継続／数えない→人間1で条件成立（妖狐勝利）。
    const g = base(['wolf', true], ['villager', true], ['fox', true])
    expect(computeWinner(g, true)).toBeNull()
    expect(computeWinner(g, false)).toBe('fox')
  })
  it('妖狐を数えない設定でも、妖狐が死亡していれば村人だけで人数を比べる', () => {
    expect(computeWinner(base(['wolf', true], ['villager', true], ['villager', true], ['fox', false]), false)).toBeNull()
    expect(computeWinner(base(['wolf', true], ['villager', true], ['fox', false]), false)).toBe('wolf')
  })
})

describe('妖狐の能力', () => {
  beforeEach(setupFox15)

  it('人狼に襲撃されても死亡しない（襲撃は失敗）', () => {
    st().setWolfAction({ day: 1, targetId: 'p8' })
    expect(byId('p8').alive).toBe(true)
    expect(night()?.wolf?.success).toBe(false)
  })
  it('襲撃先が妖狐なら、別の人を護衛しても妖狐は生存したまま（護衛成功にもならない）', () => {
    st().setWolfAction({ day: 1, targetId: 'p8' })
    st().setBodyguardAction({ day: 1, targetId: 'p9' })
    expect(byId('p8').alive).toBe(true)
    expect(night()?.bodyguard?.success).toBe(false)
    expect(night()?.wolf?.success).toBe(false)
  })
  it('予言されると死亡する（呪殺）。結果は人間判定', () => {
    st().setWolfAction({ day: 1, targetId: 'p9' })
    st().setSeerAction({ day: 1, targetId: 'p8' })
    expect(night()?.seer?.result).toBe('not-wolf')
    expect(byId('p8').alive).toBe(false)
    expect(byId('p8').death?.trueCause).toBe('curse')
    // 参加者には襲撃死と同じに見える
    expect(byId('p8').death?.publicCause).toBe('襲撃')
  })
  it('呪殺された妖狐を、襲撃先と同じ人を護衛しても蘇生させない', () => {
    st().setWolfAction({ day: 1, targetId: 'p8' })
    st().setSeerAction({ day: 1, targetId: 'p8' })
    st().setBodyguardAction({ day: 1, targetId: 'p8' })
    expect(byId('p8').alive).toBe(false)
    expect(byId('p8').death?.trueCause).toBe('curse')
  })
  it('通常の護衛成功は従来どおり襲撃死を取り消す', () => {
    st().setWolfAction({ day: 1, targetId: 'p9' })
    expect(byId('p9').alive).toBe(false)
    st().setBodyguardAction({ day: 1, targetId: 'p9' })
    expect(byId('p9').alive).toBe(true)
  })
  it('処刑された妖狐の霊媒結果は人間', () => {
    st().setMediumAction({ day: 1, targetId: 'p8' })
    expect(night()?.medium?.result).toBe('not-wolf')
  })
})

describe('人数変更', () => {
  it('11人村・15人村へ変更すると登録済みの実役職が未確認に戻る', () => {
    const g = createInitialGameState()
    g.players = g.players.map((p, i) => ({ ...p, actualRole: i === 0 ? 'wolf' : null }))
    useGameStore.setState({ game: g })
    st().setPlayerCount(15)
    expect(st().game.players).toHaveLength(15)
    expect(st().game.players.every((p) => p.actualRole === null)).toBe(true)
    st().setPlayerCount(11)
    expect(st().game.players).toHaveLength(11)
  })
  it('13⇔14人は役職を保つ', () => {
    const g = createInitialGameState()
    g.players = g.players.map((p, i) => ({ ...p, actualRole: i === 0 ? 'wolf' : null }))
    useGameStore.setState({ game: g })
    st().setPlayerCount(14)
    expect(st().game.players[0].actualRole).toBe('wolf')
  })
})

describe('AIの処刑余裕数（人外の最大人数）', () => {
  it('人数ごとの人狼陣営の最大人数が反映される（11人村は3人、13人・15人村は4人）', async () => {
    const { buildAiView } = await import('../domain/ai/view')
    const { executionMargin } = await import('../domain/ai/analysis')
    for (const [n, evil] of [[11, 3], [13, 4], [15, 4]] as const) {
      const g = createInitialGameState()
      g.day = 2
      g.players = Array.from({ length: n }, (_, i) => ({ ...player(`p${i + 1}`, i === 0 ? 'seer' : 'villager'), registrationOrder: i + 1, isAi: i === 0 }))
      expect(executionMargin(buildAiView(g, 'p1')).remainingEvil).toBe(evil)
    }
  })
})

describe('役職確認順と初日白（妖狐）', () => {
  it('15人村の役職確認順は 人狼→妖狐→予言者→霊媒師→狩人→狂人', async () => {
    const { roleConfirmOrderFor } = await import('../domain/types')
    expect(roleConfirmOrderFor(15)).toEqual(['wolf', 'fox', 'seer', 'medium', 'bodyguard', 'madman'])
    // 妖狐のいない村では妖狐が入らない。
    expect(roleConfirmOrderFor(13)).toEqual(['wolf', 'seer', 'medium', 'bodyguard', 'madman'])
  })

  it('妖狐のいる村では、妖狐が確定するまで初日白を抽選しない', () => {
    const g = createInitialGameState()
    g.meta.playerCount = 15
    g.players = ROLES15.map((_, i) => ({ ...player(`p${i + 1}`, 'villager'), actualRole: null, registrationOrder: i + 1 }))
    useGameStore.setState({ game: g })
    for (const id of ['p1', 'p2', 'p3']) st().setActualRole(id, 'wolf')
    st().setActualRole('p4', 'seer') // 妖狐より先に予言者を登録しても抽選されない
    expect(st().game.day1WhiteNotice).toBeNull()
    st().setActualRole('p8', 'fox')
    expect(st().game.day1WhiteNotice).not.toBeNull()
  })

  it('初日白は人狼・妖狐・予言者本人以外から選ばれる（妖狐に当たらない）', () => {
    for (let n = 0; n < 60; n++) {
      const g = createInitialGameState()
      g.meta.playerCount = 15
      g.players = ROLES15.map((_, i) => ({ ...player(`p${i + 1}`, 'villager'), actualRole: null, registrationOrder: i + 1 }))
      useGameStore.setState({ game: g })
      for (const id of ['p1', 'p2', 'p3']) st().setActualRole(id, 'wolf')
      st().setActualRole('p8', 'fox')
      st().setActualRole('p4', 'seer')
      const white = st().game.day1WhiteNotice!
      expect(white).toBeTruthy()
      expect(['p1', 'p2', 'p3', 'p4', 'p8']).not.toContain(white)
    }
  })

  it('妖狐のいない村は従来どおり、人狼全員と予言者で抽選される', () => {
    const g = createInitialGameState()
    g.players = g.players.map((p) => ({ ...p, actualRole: null }))
    useGameStore.setState({ game: g })
    for (const id of ['p1', 'p2', 'p3']) st().setActualRole(id, 'wolf')
    expect(st().game.day1WhiteNotice).toBeNull()
    st().setActualRole('p4', 'seer')
    expect(st().game.day1WhiteNotice).not.toBeNull()
  })
})

describe('参加者の反映と試合ごとのルール', () => {
  it('試合のルール（妖狐を人間に数えるか）がゲーム設定へ引き継がれ、人数も合う', () => {
    useGameStore.setState({ game: createInitialGameState() })
    const entries = Array.from({ length: 15 }, (_, i) => ({ name: `人${i + 1}`, isAi: false }))
    expect(st().applyParticipants(entries, true, { foxCountsAsHuman: false })).toBe(true)
    expect(st().game.players).toHaveLength(15)
    expect(st().game.meta.playerCount).toBe(15)
    expect(st().game.meta.foxCountsAsHuman).toBe(false)
  })
  it('ルールを渡さなければ設定はそのまま', () => {
    const g = createInitialGameState()
    g.meta.foxCountsAsHuman = false
    useGameStore.setState({ game: g })
    const entries = Array.from({ length: 13 }, (_, i) => ({ name: `人${i + 1}`, isAi: false }))
    st().applyParticipants(entries, true)
    expect(st().game.meta.foxCountsAsHuman).toBe(false)
  })
})

describe('AI予言者CO時の結果開示', () => {
  it('COの発言で、初日白と過去の夜の結果がすべて公表結果として記録される', () => {
    setupFox15()
    const g = st().game
    g.day = 3
    g.day1WhiteNotice = 'p9'
    g.nightRecords = [
      { day: 1, seer: { targetId: 'p10', result: 'not-wolf' } },
      { day: 2, seer: { targetId: 'p1', result: 'wolf' } },
      { day: 3, seer: { targetId: 'p11', result: 'not-wolf' } }, // 当日夜の結果はまだ無関係
    ] as never
    useGameStore.setState({ game: g })
    st().addCoRecord({ playerId: 'p4', claimedRole: 'seer', day: 3, discloseResults: true })
    const claims = st().game.resultClaims.filter((c) => c.speakerId === 'p4')
    expect(claims.map((c) => [c.targetId, c.result, c.targetDay])).toEqual([
      ['p9', 'not-wolf', 1],
      ['p10', 'not-wolf', 2],
      ['p1', 'wolf', 3],
    ])
  })

  it('フラグなし・予言者以外では結果を記録しない', () => {
    setupFox15()
    const g = st().game
    g.day1WhiteNotice = 'p9'
    useGameStore.setState({ game: g })
    st().addCoRecord({ playerId: 'p4', claimedRole: 'seer', day: 1 })
    expect(st().game.resultClaims).toHaveLength(0)
    st().addCoRecord({ playerId: 'p9', claimedRole: 'seer', day: 1, discloseResults: true }) // 村人は結果を持たない
    expect(st().game.resultClaims).toHaveLength(0)
  })

  it('騙りの予言者：初日＋過去の夜の件数ぶん、重複しない対象で結果が出る', () => {
    setupFox15()
    const g = st().game
    g.day = 3
    useGameStore.setState({ game: g })
    st().addCoRecord({ playerId: 'p1', claimedRole: 'seer', day: 3, discloseResults: true })
    const claims = st().game.resultClaims.filter((c) => c.speakerId === 'p1')
    expect(claims).toHaveLength(3)
    expect(new Set(claims.map((c) => c.targetId)).size).toBe(3)
    expect(claims.some((c) => c.targetId === 'p1')).toBe(false)
    expect(claims.every((c) => c.kind === 'seer')).toBe(true)
  })

  it('騙りの予言者：初日の結果はかならず白、人狼は仲間に黒を出さない（多数のゲームIDで確認）', () => {
    for (let k = 0; k < 200; k++) {
      setupFox15()
      const g = st().game
      g.day = 4
      g.meta.gameId = `fake-${k}`
      useGameStore.setState({ game: g })
      for (const fakeId of ['p1', 'p7']) {
        const me = g.players.find((p) => p.id === fakeId)!
        const results = claimResultsFor(st().game, fakeId, 'seer')
        expect(results.length).toBeGreaterThan(1)
        expect(results[0].result).toBe('not-wolf')
        if (me.actualRole === 'wolf') {
          for (const r of results) {
            const t = g.players.find((p) => p.id === r.targetId)!
            if (t.actualRole === 'wolf') expect(r.result).toBe('not-wolf')
          }
        }
      }
    }
  })

  it('真の霊媒師：確定済みの霊媒結果を、騙りの霊媒師：処刑者への適当な結果を出す', () => {
    setupFox15()
    const g = st().game
    g.day = 3
    g.nightRecords = [
      { day: 1, medium: { day: 1, targetId: 'p9', result: 'not-wolf' } },
      { day: 2, medium: { day: 2, targetId: 'p1', result: 'wolf' } },
    ] as never
    g.voteRounds = [
      { day: 1, kind: 'normal', resolved: true, executedId: 'p9', votes: [], candidateIds: [] },
      { day: 2, kind: 'normal', resolved: true, executedId: 'p1', votes: [], candidateIds: [] },
    ] as never
    useGameStore.setState({ game: g })
    st().addCoRecord({ playerId: 'p5', claimedRole: 'medium', day: 3, discloseResults: true })
    expect(st().game.resultClaims.filter((c) => c.speakerId === 'p5').map((c) => [c.targetId, c.result, c.kind])).toEqual([
      ['p9', 'not-wolf', 'medium'],
      ['p1', 'wolf', 'medium'],
    ])
    st().addCoRecord({ playerId: 'p7', claimedRole: 'medium', day: 3, discloseResults: true }) // 狂人の騙り
    const fake = st().game.resultClaims.filter((c) => c.speakerId === 'p7')
    expect(fake.map((c) => c.targetId)).toEqual(['p9', 'p1'])
  })
})

describe('真の予言者のクイックCO「結果開示」', () => {
  it('予言者CO中の真の予言者だけ、まだ公表していない正しい結果をまとめて記録する', () => {
    setupFox15()
    const g = st().game
    g.day = 3
    g.day1WhiteNotice = 'p9'
    g.nightRecords = [
      { day: 1, seer: { targetId: 'p10', result: 'not-wolf' } },
      { day: 2, seer: { targetId: 'p1', result: 'wolf' } },
    ] as never
    useGameStore.setState({ game: g })
    // CO前は何も出さない
    expect(undisclosedTrueResults(st().game, 'p4', 'seer')).toEqual([])
    st().addCoRecord({ playerId: 'p4', claimedRole: 'seer', day: 3 })
    // 初日白はドラッグで公表済み → 残り2件
    st().addJudgmentByDrag('p4', 'p9', 'not-wolf', 'seer')
    expect(undisclosedTrueResults(st().game, 'p4', 'seer').map((r) => r.targetId)).toEqual(['p10', 'p1'])
    st().discloseTrueResults('p4', 'seer')
    const claims = st().game.resultClaims.filter((c) => c.speakerId === 'p4')
    expect(claims.map((c) => [c.targetId, c.result, c.targetDay])).toEqual([
      ['p9', 'not-wolf', 1],
      ['p10', 'not-wolf', 2],
      ['p1', 'wolf', 3],
    ])
    expect(undisclosedTrueResults(st().game, 'p4', 'seer')).toEqual([])
    // 騙りの予言者（人狼p1）には出さない
    st().addCoRecord({ playerId: 'p1', claimedRole: 'seer', day: 3 })
    expect(undisclosedTrueResults(st().game, 'p1', 'seer')).toEqual([])
  })

  it('霊媒師CO中の真の霊媒師も、まだ公表していない正しい霊媒結果をまとめて記録する（騙りには出さない）', () => {
    setupFox15()
    const g = st().game
    g.day = 3
    g.nightRecords = [
      { day: 1, medium: { day: 1, targetId: 'p9', result: 'not-wolf' } },
      { day: 2, medium: { day: 2, targetId: 'p1', result: 'wolf' } },
    ] as never
    useGameStore.setState({ game: g })
    expect(undisclosedTrueResults(st().game, 'p5', 'medium')).toEqual([])
    st().addCoRecord({ playerId: 'p5', claimedRole: 'medium', day: 3 })
    expect(undisclosedTrueResults(st().game, 'p5', 'medium').map((r) => [r.targetId, r.result])).toEqual([
      ['p9', 'not-wolf'],
      ['p1', 'wolf'],
    ])
    st().discloseTrueResults('p5', 'medium')
    expect(st().game.resultClaims.filter((c) => c.speakerId === 'p5').map((c) => [c.kind, c.targetId, c.result, c.targetDay])).toEqual([
      ['medium', 'p9', 'not-wolf', 1],
      ['medium', 'p1', 'wolf', 2],
    ])
    expect(undisclosedTrueResults(st().game, 'p5', 'medium')).toEqual([])
    // 狂人の霊媒師騙りには出さない
    st().addCoRecord({ playerId: 'p7', claimedRole: 'medium', day: 3 })
    expect(undisclosedTrueResults(st().game, 'p7', 'medium')).toEqual([])
  })
})

describe('夜の死亡の表示', () => {
  it('その夜に襲撃された人は、昼フェイズに戻るまで生存者として見せる', () => {
    setupFox15()
    const g = st().game
    g.day = 2
    g.phase = 'night'
    g.players = g.players.map((p) =>
      p.id === 'p9' ? { ...p, alive: false, death: { day: 2, phase: 'night', trueCause: 'wolf-attack', publicCause: '襲撃' } } : p,
    )
    const p9 = g.players.find((p) => p.id === 'p9')!
    expect(isShownAlive(g, p9)).toBe(true)
    expect(isShownAlive({ ...g, phase: 'day', day: 3 }, p9)).toBe(false)
    // 前日までの処刑者は夜でも死亡として見せる
    const executed = { ...p9, death: { day: 2, phase: 'vote' as const, trueCause: 'execution' as const, publicCause: '処刑' } }
    expect(isShownAlive(g, executed)).toBe(false)
  })
})

describe('CO済みAIの翌日の結果開示', () => {
  it('翌日になると新しい結果が通知され、発言で記録される。記録後は通知が消える', () => {
    setupFox15()
    const g = st().game
    g.day = 1
    g.day1WhiteNotice = 'p9'
    g.players = g.players.map((p) => (p.id === 'p4' || p.id === 'p1' ? { ...p, isAi: true } : p))
    useGameStore.setState({ game: g })
    st().addCoRecord({ playerId: 'p4', claimedRole: 'seer', day: 1, discloseResults: true })
    st().addCoRecord({ playerId: 'p1', claimedRole: 'seer', day: 1, discloseResults: true })
    expect(pendingAiResultNotices(st().game)).toEqual([])
    const g2 = st().game
    g2.day = 2
    g2.nightRecords = [{ day: 1, seer: { targetId: 'p10', result: 'not-wolf' } }] as never
    useGameStore.setState({ game: g2 })
    const ns = pendingAiResultNotices(st().game)
    expect(ns.map((n) => [n.aiId, n.results.length, n.startIndex])).toEqual([['p1', 1, 1], ['p4', 1, 1]])
    st().discloseAiResults('p4')
    st().discloseAiResults('p1')
    expect(st().game.resultClaims.filter((c) => c.speakerId === 'p4').map((c) => [c.targetId, c.targetDay])).toEqual([['p9', 1], ['p10', 2]])
    expect(st().game.resultClaims.filter((c) => c.speakerId === 'p1')).toHaveLength(2)
    expect(pendingAiResultNotices(st().game)).toEqual([])
  })
})
