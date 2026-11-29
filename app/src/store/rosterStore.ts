import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { newEventId } from '../domain/factory'
import { parseNames, planSchedule, type RosterGame, type RosterMember, type SavedMemberList } from '../domain/roster'

// 参加者名簿と試合の組み合わせ。ゲーム記録とは別に保存し、新規ゲームでも消えない。
type RosterStore = {
  members: RosterMember[]
  plannedGames: number
  seats: number // 1戦あたりの人間の参加人数
  games: RosterGame[]
  // いつものメンバー（名前を付けて保存した名簿）。名簿をすべて削除しても消えない。
  savedLists: SavedMemberList[]
  addMembers: (text: string) => void
  // 名前の一覧を名簿に追加する。追加した人数と、すでに名簿にいた人数を返す。
  addMemberNames: (names: string[]) => { added: number; existing: number }
  // 今の名簿の名前を、指定した名前で保存する（同じ名前があれば上書き）。
  saveList: (listName: string) => void
  // 保存した名簿を読み込む。名簿にいない人は追加し、すでにいる人は出席にする。
  loadList: (listId: string) => { added: number; existing: number }
  removeList: (listId: string) => void
  renameMember: (id: string, name: string) => void
  removeMember: (id: string) => void
  removeMembers: (ids: string[]) => void
  togglePresent: (id: string) => void
  setPlannedGames: (n: number) => void
  setSeats: (n: number) => void
  generateSchedule: () => void
  toggleParticipant: (gameId: string, memberId: string) => void
  // 参加／不参加を指定して設定する（ドラッグでまとめて切り替えるとき用）。
  setParticipant: (gameId: string, memberId: string, on: boolean) => void
  setGameStatus: (gameId: string, status: RosterGame['status']) => void
  clearAll: () => void
}

export const useRosterStore = create<RosterStore>()(
  persist(
    (set, get) => ({
      members: [],
      plannedGames: 4,
      seats: 13,
      games: [],
      savedLists: [],

      addMembers: (text) => {
        get().addMemberNames(parseNames(text))
      },
      addMemberNames: (names) => {
        const existing = new Set(get().members.map((m) => m.name))
        const fresh = [...new Set(names.map((n) => n.trim()).filter((n) => n && !existing.has(n)))]
        const already = new Set(names.filter((n) => existing.has(n)))
        set((s) => ({
          members: [
            // すでに名簿にいる人は出席に戻す。
            ...s.members.map((m) => (already.has(m.name) && !m.present ? { ...m, present: true } : m)),
            ...fresh.map((name) => ({ id: newEventId('m'), name, present: true })),
          ],
        }))
        return { added: fresh.length, existing: already.size }
      },
      saveList: (listName) => {
        const name = listName.trim()
        if (!name) return
        const names = get().members.map((m) => m.name.trim()).filter((n) => n)
        set((s) => {
          const same = s.savedLists.find((l) => l.name === name)
          if (same) return { savedLists: s.savedLists.map((l) => (l.id === same.id ? { ...l, names } : l)) }
          return { savedLists: [...s.savedLists, { id: newEventId('ml'), name, names }] }
        })
      },
      loadList: (listId) => {
        const list = get().savedLists.find((l) => l.id === listId)
        if (!list) return { added: 0, existing: 0 }
        return get().addMemberNames(list.names)
      },
      removeList: (listId) => set((s) => ({ savedLists: s.savedLists.filter((l) => l.id !== listId) })),
      renameMember: (id, name) => set((s) => ({ members: s.members.map((m) => (m.id === id ? { ...m, name } : m)) })),
      removeMember: (id) => get().removeMembers([id]),
      // 一括削除。未実施の試合からも外す（終了済みの試合の記録は残す）。
      removeMembers: (ids) => {
        const del = new Set(ids)
        set((s) => ({
          members: s.members.filter((m) => !del.has(m.id)),
          games: s.games.map((g) => (g.status === 'planned' ? { ...g, participantIds: g.participantIds.filter((x) => !del.has(x)) } : g)),
        }))
      },
      togglePresent: (id) => set((s) => ({ members: s.members.map((m) => (m.id === id ? { ...m, present: !m.present } : m)) })),
      setPlannedGames: (n) => set({ plannedGames: Math.max(1, Math.min(20, n)) }),
      setSeats: (n) => set({ seats: Math.max(1, Math.min(14, n)) }),

      // 終了済みの試合は残し、予定の試合だけを出席者から作り直す。
      generateSchedule: () =>
        set((s) => {
          const played = s.games.filter((g) => g.status === 'played').sort((a, b) => a.index - b.index)
          const remaining = Math.max(0, s.plannedGames - played.length)
          const plans = planSchedule({
            memberIds: s.members.filter((m) => m.present).map((m) => m.id),
            playedGames: played.map((g) => g.participantIds),
            remainingGames: remaining,
            seats: s.seats,
          })
          const planned: RosterGame[] = plans.map((ids, i) => ({
            id: newEventId('rg'),
            index: played.length + i + 1,
            participantIds: ids,
            status: 'planned',
          }))
          return { games: [...played, ...planned] }
        }),
      toggleParticipant: (gameId, memberId) => {
        const g = get().games.find((x) => x.id === gameId)
        if (g) get().setParticipant(gameId, memberId, !g.participantIds.includes(memberId))
      },
      setParticipant: (gameId, memberId, on) =>
        set((s) => ({
          games: s.games.map((g) => {
            if (g.id !== gameId || g.status !== 'planned') return g
            const has = g.participantIds.includes(memberId)
            if (has === on) return g
            const ids = on ? [...g.participantIds, memberId] : g.participantIds.filter((x) => x !== memberId)
            const order = new Map(s.members.map((m, i) => [m.id, i]))
            return { ...g, participantIds: ids.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)) }
          }),
        })),
      setGameStatus: (gameId, status) => set((s) => ({ games: s.games.map((g) => (g.id === gameId ? { ...g, status } : g)) })),
      clearAll: () => set({ members: [], games: [] }),
    }),
    { name: 'wolf-gm-tool-roster' },
  ),
)
