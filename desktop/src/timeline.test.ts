import { describe, expect, it } from 'vitest'
import { createInitialGameState } from '@app/domain/factory'
import type { GameState } from '@app/domain/types'
import { buildTimeline } from './timeline'
import { parseGameJson } from './importGame'
import { comparePlayers } from './playerOrder'

function sampleGame(): GameState {
  const g = createInitialGameState()
  g.players[0].displayName = 'A'
  g.players[1].displayName = 'B'
  g.players[2].displayName = 'C'
  g.day = 1
  g.phase = 'night'
  g.coRecords.push({
    id: 'co1', eventOrder: 1, day: 1, claimedRole: 'seer', playerId: 'p1', recordedAt: '', status: 'active',
    supersedes: null, note: '', afterVoteCount: null,
  })
  g.resultClaims.push({
    id: 'r1', eventOrder: 2, coId: 'co1', kind: 'seer', speakerId: 'p1', targetId: 'p2', targetDay: 0,
    announcedDay: 1, result: 'not-wolf', recordedAt: '', retracted: false,
  })
  g.voteRounds.push({
    id: 'v1', day: 1, kind: 'normal', aiOrder: null, candidateIds: [], executedId: 'p3', resolved: true, nextVoteOrder: 3,
    votes: [
      { voterId: 'p1', targetId: 'p3', recordedAt: '', order: 1, globalOrder: 1, afterEventOrder: 2 },
      { voterId: 'p2', targetId: 'p3', recordedAt: '', order: 2, globalOrder: 2, afterEventOrder: 2 },
    ],
  })
  g.nightRecords.push({
    day: 1, seer: { day: 1, targetId: 'p2', result: 'not-wolf' }, seerSkipped: false, medium: null, mediumSkipped: false,
    bodyguard: null, guardSkipped: false, wolf: { day: 1, targetId: 'p2', success: true },
  })
  return g
}

describe('buildTimeline', () => {
  it('CO・結果・投票・夜の順に並べる', () => {
    const t = buildTimeline(sampleGame())
    expect(t.map((e) => e.kind)).toEqual(['co', 'result', 'vote', 'night'])
    expect(t[0].text).toBe('Aが予言者CO')
    expect(t[1].text).toBe('Aの予言結果：Bは人間（0日目）')
    expect(t[2].text).toBe('通常投票：Cに2票（A・B） → Cを処刑')
    expect(t[3].text).toBe('夜　襲撃：B／予言：Bは人間')
  })

  it('撤回したCOは無効として印を付ける', () => {
    const g = sampleGame()
    g.coRecords[0].status = 'retracted'
    const co = buildTimeline(g).find((e) => e.kind === 'co')
    expect(co?.inactive).toBe(true)
    expect(co?.text).toContain('（撤回）')
  })
})

describe('comparePlayers', () => {
  it('役職順は人狼から村人の順、同じ役職は番号順、未確定は最後', () => {
    const g = createInitialGameState()
    const roles = ['villager', 'seer', 'wolf', null, 'madman', 'wolf'] as const
    const players = g.players.slice(0, 6).map((p, i) => ({ ...p, actualRole: roles[i] }))
    expect([...players].sort(comparePlayers('role')).map((p) => p.id)).toEqual(['p3', 'p6', 'p5', 'p2', 'p1', 'p4'])
    expect([...players].reverse().sort(comparePlayers('seat')).map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'])
  })
})

describe('parseGameJson', () => {
  it('書き出したJSONを読み込め、控え（history）は空にする', () => {
    const g = sampleGame()
    g.history.push({ label: 'x', timestamp: '', snapshot: '{}' })
    const r = parseGameJson(JSON.stringify(g))
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.game.meta.gameId).toBe(g.meta.gameId)
      expect(r.game.history).toEqual([])
    }
  })

  it('GM記録ツールの記録でないものは断る', () => {
    expect(parseGameJson('not json').ok).toBe(false)
    expect(parseGameJson('{"foo":1}').ok).toBe(false)
  })
})
