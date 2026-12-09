import { beforeEach, describe, expect, it } from 'vitest'
import { useGameStore } from './gameStore'
import { createInitialGameState } from '../domain/factory'
import { viewpointKnowledge, viewpointSetupProblem } from '../domain/viewpoint'

const st = () => useGameStore.getState()
const byId = (id: string) => st().game.players.find((p) => p.id === id)!

// 13人村の準備中の試合（実役職は未登録）。
function setup13() {
  const g = createInitialGameState()
  g.players = g.players.map((p) => ({ ...p, actualRole: null, isAi: false }))
  useGameStore.setState({ game: g })
}

describe('プレイヤー目線の記録モード', () => {
  beforeEach(setup13)

  it('目線モードにすると実役職の割り振りが消え、自分と役職を選ぶまで登録を完了できない', () => {
    useGameStore.setState({ game: { ...st().game, players: st().game.players.map((p) => ({ ...p, actualRole: 'villager' })) } })
    st().setViewpointMode(true)
    expect(st().game.players.every((p) => p.actualRole === null)).toBe(true)
    expect(st().completeRegistration()).toBe(false)
    const me = st().game.players[0].id
    st().setViewpointSelf(me)
    expect(viewpointSetupProblem(st().game)).toMatch('役職')
    st().setViewpointRole('seer')
    expect(st().completeRegistration()).toBe(true)
    expect(st().game.phase).toBe('day')
    // 自分以外の役職は未確定のまま（村人で埋めない）。
    expect(st().game.players.filter((p) => p.actualRole !== null).map((p) => p.id)).toEqual([me])
  })

  it('人狼なら仲間の人狼を人数分選ぶまで登録を完了できない', () => {
    st().setViewpointMode(true)
    const [me, a, b] = st().game.players.map((p) => p.id)
    st().setViewpointSelf(me)
    st().setViewpointRole('wolf')
    st().toggleViewpointWolfMate(a)
    expect(viewpointSetupProblem(st().game)).toMatch('仲間の人狼')
    st().toggleViewpointWolfMate(b)
    expect(viewpointSetupProblem(st().game)).toBeNull()
    // 役職を選び直すと、仲間の選択は消える。
    st().setViewpointRole('madman')
    expect(byId(a).actualRole).toBeNull()
  })

  it('AIプレイヤーがいると登録を完了できない', () => {
    st().setViewpointMode(true)
    const me = st().game.players[0].id
    st().setViewpointSelf(me)
    st().setViewpointRole('villager')
    useGameStore.setState({ game: { ...st().game, players: st().game.players.map((p, i) => (i === 3 ? { ...p, isAi: true } : p)) } })
    expect(viewpointSetupProblem(st().game)).toMatch('AI')
    expect(st().completeRegistration()).toBe(false)
  })

  it('朝の発表で夜の死亡者を記録して翌日へ進み、勝敗は自動で決めない', () => {
    st().setViewpointMode(true)
    const ids = st().game.players.map((p) => p.id)
    st().setViewpointSelf(ids[0])
    st().setViewpointRole('villager')
    st().completeRegistration()
    useGameStore.setState({ game: { ...st().game, phase: 'night' } })
    st().setViewpointNote(1, 'seer', ids[4])
    st().finishViewpointNight([ids[5]])
    expect(st().game.day).toBe(2)
    expect(st().game.phase).toBe('day')
    expect(byId(ids[5]).alive).toBe(false)
    expect(byId(ids[5]).death?.phase).toBe('night')
    // 人狼の役職が登録されていなくても、村人陣営の勝ちにはならない。
    expect(st().game.finished).toBe(false)
    expect(st().game.viewpointNotes).toEqual([{ day: 1, kind: 'seer', targetId: ids[4] }])
  })

  it('同じ夜の同じ行動のメモは上書きし、null で消す', () => {
    const [, a, b] = st().game.players.map((p) => p.id)
    st().setViewpointNote(1, 'wolf', a)
    st().setViewpointNote(1, 'wolf', b)
    expect(st().game.viewpointNotes).toEqual([{ day: 1, kind: 'wolf', targetId: b }])
    st().setViewpointNote(1, 'wolf', null)
    expect(st().game.viewpointNotes).toEqual([])
  })

  it('処刑者だけを記録すると、今日のまだ確定していない投票を置き換えて処刑を確定する', () => {
    st().setViewpointMode(true)
    const ids = st().game.players.map((p) => p.id)
    st().setViewpointSelf(ids[0])
    st().setViewpointRole('villager')
    st().completeRegistration()
    // 票も記録しかけてから、処刑者だけの記録に切り替えた場合。
    st().startVoteRound({ day: 1, kind: 'normal', aiOrder: null, candidateIds: ids })
    st().recordViewpointExecution(ids[3])
    const rounds = st().game.voteRounds.filter((r) => r.day === 1)
    expect(rounds).toHaveLength(1)
    expect(rounds[0]).toMatchObject({ executedId: ids[3], resolved: true, executionOnly: true, votes: [] })
    expect(byId(ids[3]).alive).toBe(false)
    expect(byId(ids[3]).death?.phase).toBe('execution')
    expect(st().game.finished).toBe(false)
    // 1つ戻ると、処刑の記録がなくなる。
    st().undo()
    expect(byId(ids[3]).alive).toBe(true)
  })

  it('処刑なしも記録でき、投票の記録のしかたは次の試合にも引き継ぐ', () => {
    st().setViewpointMode(true)
    st().recordViewpointExecution(null)
    expect(st().game.voteRounds.at(-1)).toMatchObject({ executedId: null, resolved: true })
    expect(st().game.players.every((p) => p.alive)).toBe(true)
    st().setViewpointDetailedVote(true)
    st().resetGame({ keepPlayers: true })
    expect(st().game.meta.viewpoint).toEqual({ playerId: null, detailedVote: true })
  })

  it('予言・霊媒の結果をメモに付けられ、予言先を変えると結果は消える', () => {
    st().setViewpointMode(true)
    const [, a, b, c] = st().game.players.map((p) => p.id)
    st().setViewpointNote(1, 'seer', a)
    st().setViewpointNoteResult(1, 'seer', a, 'wolf')
    // 同じ予言先を選び直しても結果は残る。
    st().setViewpointNote(1, 'seer', a)
    expect(st().game.viewpointNotes).toEqual([{ day: 1, kind: 'seer', targetId: a, judge: 'wolf' }])
    expect(viewpointKnowledge(st().game, a)).toBe('wolf')
    st().setViewpointNote(1, 'seer', b)
    expect(st().game.viewpointNotes).toEqual([{ day: 1, kind: 'seer', targetId: b }])
    // 霊媒はメモがなくても、結果を付けるとメモができる。null で結果だけ消す。
    st().setViewpointNoteResult(1, 'medium', c, 'not-wolf')
    expect(viewpointKnowledge(st().game, c)).toBe('not-wolf')
    st().setViewpointNoteResult(1, 'medium', c, null)
    expect(viewpointKnowledge(st().game, c)).toBeNull()
  })

  it('予言者は初日白を記録でき、参加者の結果として人間になる。役職を選び直すと消える', () => {
    st().setViewpointMode(true)
    const [me, a] = st().game.players.map((p) => p.id)
    st().setViewpointSelf(me)
    st().setViewpointRole('seer')
    st().setDay1WhiteNotice(a)
    expect(st().completeRegistration()).toBe(true)
    expect(st().game.day1WhiteNotice).toBe(a)
    expect(viewpointKnowledge(st().game, a)).toBe('not-wolf')
    // 予言者でなければ、登録完了で初日白は残らない。
    setup13()
    st().setViewpointMode(true)
    st().setViewpointSelf(me)
    st().setViewpointRole('seer')
    st().setDay1WhiteNotice(a)
    st().setViewpointRole('villager')
    expect(st().game.day1WhiteNotice).toBeNull()
  })

  it('朝の発表で死亡者を記録して、GMが発表した勝敗で終了できる（翌日へは進まない）', () => {
    st().setViewpointMode(true)
    const ids = st().game.players.map((p) => p.id)
    st().setViewpointSelf(ids[0])
    st().setViewpointRole('villager')
    st().completeRegistration()
    useGameStore.setState({ game: { ...st().game, day: 3, phase: 'night' } })
    st().finishViewpointNightWithWinner([ids[2]], 'wolf')
    expect(st().game).toMatchObject({ day: 3, finished: true, winner: 'wolf', phase: 'finished' })
    expect(byId(ids[2]).alive).toBe(false)
    expect(byId(ids[2]).death).toMatchObject({ day: 3, phase: 'night' })
    // 1つ戻ると、終了と死亡の記録がなくなる。
    st().undo()
    expect(st().game.finished).toBe(false)
    expect(byId(ids[2]).alive).toBe(true)
  })
})
