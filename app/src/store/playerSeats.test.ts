import { beforeEach, describe, expect, it } from 'vitest'
import { useGameStore } from './gameStore'

const S = () => useGameStore.getState()

describe('参加者の反映（AIを含む）', () => {
  beforeEach(() => {
    S().resetGame()
  })

  it('名簿にAIがいれば、人間を先・AIを後ろの席にしてAI席も置き換える', () => {
    const entries = [
      ...Array.from({ length: 6 }, (_, i) => ({ name: `人${i + 1}`, isAi: false })),
      { name: 'AI1', isAi: true },
      ...Array.from({ length: 5 }, (_, i) => ({ name: `人${i + 7}`, isAi: false })),
      { name: 'AI2', isAi: true },
    ]
    expect(S().applyParticipants(entries, true)).toBe(true)
    const ps = S().game.players
    expect(ps).toHaveLength(13)
    expect(ps.slice(11).map((p) => [p.displayName, p.isAi])).toEqual([
      ['AI1', true],
      ['AI2', true],
    ])
    expect(ps.slice(0, 11).every((p) => !p.isAi)).toBe(true)
  })

  it('人数が13人・14人でなければ反映しない', () => {
    expect(S().applyParticipants([{ name: '人1', isAi: false }], true)).toBe(false)
  })

  it('全員を外すと「プレイヤーN」・人間に戻る', () => {
    const p = S().game.players[2]
    S().setPlayerSeat(p.id, { displayName: 'AI1', isAi: true })
    expect(S().game.players[2]).toMatchObject({ displayName: 'AI1', isAi: true })
    S().clearPlayerSeats()
    expect(S().game.players[2]).toMatchObject({ displayName: 'プレイヤー3', isAi: false })
  })

  it('新規ゲームで「プレイヤーはそのまま」なら人数・名前・AIを残し、役職は消す', () => {
    const entries = [
      ...Array.from({ length: 12 }, (_, i) => ({ name: `人${i + 1}`, isAi: false })),
      { name: 'AI1', isAi: true },
    ]
    S().applyParticipants(entries, true)
    S().setActualRole(S().game.players[0].id, 'seer')
    S().resetGame({ keepPlayers: true })
    const ps = S().game.players
    expect(ps).toHaveLength(13)
    expect(ps[0]).toMatchObject({ displayName: '人1', isAi: false, actualRole: null, alive: true })
    expect(ps[12]).toMatchObject({ displayName: 'AI1', isAi: true })
    // 初期化を選べば名前も戻る
    S().resetGame()
    expect(S().game.players[0].displayName).toBe('プレイヤー1')
  })
})
