import { beforeEach, describe, expect, it } from 'vitest'
import { useRosterStore } from './rosterStore'

const S = () => useRosterStore.getState()

describe('いつものメンバー', () => {
  beforeEach(() => {
    useRosterStore.setState({ members: [], games: [], savedLists: [] })
  })

  it('今の名簿を保存し、名簿をすべて削除したあとに読み込める', () => {
    S().addMembers('山田\n佐藤\n鈴木')
    S().saveList('いつもの会')
    S().clearAll()
    expect(S().members).toHaveLength(0)
    expect(S().savedLists).toHaveLength(1)
    const res = S().loadList(S().savedLists[0].id)
    expect(res).toEqual({ added: 3, existing: 0 })
    expect(S().members.map((m) => m.name)).toEqual(['山田', '佐藤', '鈴木'])
    expect(S().members.every((m) => m.present)).toBe(true)
  })

  it('同じ名前で保存すると上書きする', () => {
    S().addMembers('山田')
    S().saveList('いつもの会')
    S().addMembers('佐藤')
    S().saveList('いつもの会')
    expect(S().savedLists).toHaveLength(1)
    expect(S().savedLists[0].names).toEqual(['山田', '佐藤'])
  })

  it('読み込み時、名簿にいる人は重複させず出席に戻す', () => {
    S().addMembers('山田\n佐藤')
    S().saveList('A')
    const sato = S().members.find((m) => m.name === '佐藤')!
    S().togglePresent(sato.id)
    S().removeMember(S().members.find((m) => m.name === '山田')!.id)
    const res = S().loadList(S().savedLists[0].id)
    expect(res).toEqual({ added: 1, existing: 1 })
    expect(S().members).toHaveLength(2)
    expect(S().members.every((m) => m.present)).toBe(true)
  })
})

describe('名簿のAIプレイヤー', () => {
  beforeEach(() => {
    useRosterStore.setState({ members: [], games: [], savedLists: [], plannedGames: 3, seats: 11 })
  })

  it('AIを追加すると AI1, AI2 の順に名前が付く', () => {
    S().addAi()
    S().addAi()
    expect(S().members.map((m) => [m.name, !!m.isAi])).toEqual([
      ['AI1', true],
      ['AI2', true],
    ])
  })

  it('出席中のAIは毎試合参加し、人間は席数どおりに選ばれる', () => {
    S().addMembers(Array.from({ length: 14 }, (_, i) => `人${i + 1}`).join('\n'))
    S().addAi()
    S().addAi()
    S().generateSchedule()
    const aiIds = S().members.filter((m) => m.isAi).map((m) => m.id)
    expect(S().games).toHaveLength(3)
    for (const g of S().games) {
      expect(g.participantIds).toHaveLength(13)
      for (const id of aiIds) expect(g.participantIds).toContain(id)
    }
  })

  it('保存・読み込みでAIかどうかも引き継ぐ', () => {
    S().addMembers('山田')
    S().addAi()
    S().saveList('A')
    S().clearAll()
    S().loadList(S().savedLists[0].id)
    expect(S().members.map((m) => [m.name, !!m.isAi])).toEqual([
      ['山田', false],
      ['AI1', true],
    ])
  })
})

describe('試合ごとのルール', () => {
  beforeEach(() => {
    useRosterStore.setState({ members: [], games: [], savedLists: [], plannedGames: 3, defaultRule: { playerCount: 13, foxCountsAsHuman: true } })
  })
  const names = (n: number) => Array.from({ length: n }, (_, i) => `人${i + 1}`).join('\n')

  it('組み合わせを作ると、各試合に既定のルールが入り、人間の人数は村の人数−AIの人数になる', () => {
    S().addMembers(names(20))
    S().addAi()
    S().setDefaultRule({ playerCount: 15, foxCountsAsHuman: false })
    S().generateSchedule()
    expect(S().games).toHaveLength(3)
    for (const g of S().games) {
      expect(g.rule).toEqual({ playerCount: 15, foxCountsAsHuman: false })
      expect(g.participantIds).toHaveLength(15) // 人間14人＋AI1人
    }
  })

  it('未実施の試合のルールだけを個別に変更できる（終了済みは変更されない）', () => {
    S().addMembers(names(14))
    S().generateSchedule()
    const [g1, g2, g3] = S().games
    S().setGameRule(g1.id, { playerCount: 11 })
    S().setGameRule(g2.id, { playerCount: 15, foxCountsAsHuman: false })
    expect(S().games[0].rule?.playerCount).toBe(11)
    expect(S().games[1].rule).toEqual({ playerCount: 15, foxCountsAsHuman: false })
    expect(S().games[2].rule).toEqual({ playerCount: 13, foxCountsAsHuman: true })
    S().setGameStatus(g3.id, 'played')
    S().setGameRule(g3.id, { playerCount: 14 })
    expect(S().games[2].rule?.playerCount).toBe(13)
  })

  it('ルールのない古い保存データの試合は、既定のルールとして扱う', async () => {
    const { ruleOfGame } = await import('../domain/roster')
    expect(ruleOfGame({ id: 'x', index: 1, participantIds: [], status: 'planned' }, { playerCount: 11, foxCountsAsHuman: true }).playerCount).toBe(11)
  })
})
