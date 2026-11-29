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
