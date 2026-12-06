import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { newEventId } from '../domain/factory'
import { DEFAULT_GAME_RULE, nextAiName, parseNames, planSchedule, type GameRule, type RosterGame, type RosterMember, type SavedMemberList } from '../domain/roster'

// 参加者名簿と試合の組み合わせ。ゲーム記録とは別に保存し、新規ゲームでも消えない。
type RosterStore = {
  members: RosterMember[]
  plannedGames: number
  seats: number // 1戦あたりの人間の参加人数（組み合わせ作成時は、既定のルールの村の人数からAIを除いた人数を使う）
  // 組み合わせを作るときに各試合へ設定する既定のルール。
  defaultRule: GameRule
  games: RosterGame[]
  // いつものメンバー（名前を付けて保存した名簿）。名簿をすべて削除しても消えない。
  savedLists: SavedMemberList[]
  addMembers: (text: string) => void
  // 名前の一覧を名簿に追加する。追加した人数と、すでに名簿にいた人数を返す。
  // isAi を true にすると AIプレイヤーとして追加する。
  addMemberNames: (names: string[], isAi?: boolean) => { added: number; existing: number }
  // AIプレイヤーを1人追加する（名前は AI1, AI2, … の空いている番号）。
  addAi: () => void
  // 今の名簿の名前を、指定した名前で保存する（同じ名前があれば上書き）。
  saveList: (listName: string) => void
  // 保存した名簿を読み込む。名簿にいない人は追加し、すでにいる人は出席にする。
  loadList: (listId: string) => { added: number; existing: number }
  removeList: (listId: string) => void
  renameMember: (id: string, name: string) => void
  removeMember: (id: string) => void
  removeMembers: (ids: string[]) => void
  togglePresent: (id: string) => void
  setMemberAi: (id: string, isAi: boolean) => void
  setPlannedGames: (n: number) => void
  setSeats: (n: number) => void
  setDefaultRule: (patch: Partial<GameRule>) => void
  // 未実施の試合のルールを変更する（終了済みの試合は変更しない）。
  setGameRule: (gameId: string, patch: Partial<GameRule>) => void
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
      defaultRule: { ...DEFAULT_GAME_RULE },
      games: [],
      savedLists: [],

      addMembers: (text) => {
        get().addMemberNames(parseNames(text))
      },
      addMemberNames: (names, isAi = false) => {
        const existing = new Set(get().members.map((m) => m.name))
        const fresh = [...new Set(names.map((n) => n.trim()).filter((n) => n && !existing.has(n)))]
        const already = new Set(names.filter((n) => existing.has(n)))
        set((s) => ({
          members: [
            // すでに名簿にいる人は出席に戻す。
            ...s.members.map((m) => (already.has(m.name) && !m.present ? { ...m, present: true } : m)),
            ...fresh.map((name) => ({ id: newEventId('m'), name, present: true, ...(isAi ? { isAi: true } : {}) })),
          ],
        }))
        return { added: fresh.length, existing: already.size }
      },
      addAi: () => {
        get().addMemberNames([nextAiName(get().members.map((m) => m.name))], true)
      },
      saveList: (listName) => {
        const name = listName.trim()
        if (!name) return
        const namesOf = (ai: boolean) =>
          get()
            .members.filter((m) => !!m.isAi === ai)
            .map((m) => m.name.trim())
            .filter((n) => n)
        const names = namesOf(false)
        const aiNames = namesOf(true)
        set((s) => {
          const same = s.savedLists.find((l) => l.name === name)
          if (same) return { savedLists: s.savedLists.map((l) => (l.id === same.id ? { ...l, names, aiNames } : l)) }
          return { savedLists: [...s.savedLists, { id: newEventId('ml'), name, names, aiNames }] }
        })
      },
      loadList: (listId) => {
        const list = get().savedLists.find((l) => l.id === listId)
        if (!list) return { added: 0, existing: 0 }
        const humans = get().addMemberNames(list.names)
        const ais = get().addMemberNames(list.aiNames ?? [], true)
        return { added: humans.added + ais.added, existing: humans.existing + ais.existing }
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
      // 名簿のメンバーをAIにする／人間に戻す（AIは出席中なら毎試合参加する扱いになる）。
      setMemberAi: (id, isAi) =>
        set((s) => ({
          members: s.members.map((m) => {
            if (m.id !== id) return m
            const { isAi: _old, ...rest } = m
            return isAi ? { ...rest, isAi: true } : rest
          }),
        })),
      setPlannedGames: (n) => set({ plannedGames: Math.max(1, Math.min(20, n)) }),
      setSeats: (n) => set({ seats: Math.max(1, Math.min(14, n)) }),
      setDefaultRule: (patch) => set((s) => ({ defaultRule: { ...s.defaultRule, ...patch } })),
      setGameRule: (gameId, patch) =>
        set((s) => ({
          games: s.games.map((g) => (g.id === gameId && g.status === 'planned' ? { ...g, rule: { ...(g.rule ?? s.defaultRule), ...patch } } : g)),
        })),

      // 終了済みの試合は残し、予定の試合だけを出席者から作り直す。
      generateSchedule: () =>
        set((s) => {
          const played = s.games.filter((g) => g.status === 'played').sort((a, b) => a.index - b.index)
          const remaining = Math.max(0, s.plannedGames - played.length)
          // 人間は参加回数がまんべんなくなるように選び、出席中のAIは毎試合参加させる。
          const humanIds = s.members.filter((m) => m.present && !m.isAi).map((m) => m.id)
          const aiIds = new Set(s.members.filter((m) => m.present && m.isAi).map((m) => m.id))
          // 人間の参加人数は、既定のルールの村の人数から、毎試合参加するAIの人数を引いた数。
          const plans = planSchedule({
            memberIds: humanIds,
            playedGames: played.map((g) => g.participantIds),
            remainingGames: remaining,
            seats: Math.max(1, s.defaultRule.playerCount - aiIds.size),
          })
          const planned: RosterGame[] = plans.map((ids, i) => {
            const chosen = new Set([...ids, ...aiIds])
            return {
              id: newEventId('rg'),
              index: played.length + i + 1,
              // 表示を安定させるため、名簿の順に並べる。
              participantIds: s.members.filter((m) => chosen.has(m.id)).map((m) => m.id),
              status: 'planned' as const,
              rule: { ...s.defaultRule },
            }
          })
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
