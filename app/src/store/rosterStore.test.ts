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
